const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { OperationsService } = require('../dist/operations/operations.service');
const { VisitsService } = require('../dist/visits/visits.service');
const { WorkflowsService } = require('../dist/workflows/workflows.service');
const { PatientsService } = require('../dist/patients/patients.service');

function services(db) {
  const operations = new OperationsService(db);
  return {
    operations,
    visits: new VisitsService(db),
    workflows: new WorkflowsService(db, operations),
  };
}

test('PostgreSQL lifecycle, concurrency and rollback invariants', async (t) => {
  assert.equal(process.env.CMS_TEST_DATABASE, 'true');
  const database = decodeURIComponent(
    new URL(process.env.DATABASE_URL).pathname.slice(1),
  );
  assert.match(database, /_test$/);
  const db = new PrismaClient();
  const competitor = new PrismaClient();
  let actor;
  try {
    assert.equal(
      (await db.$queryRaw`SELECT current_database() AS name`)[0].name,
      database,
    );
    actor = await db.user.create({
      data: {
        role: 'SUPER_ADMIN',
        email: `integrity-${randomUUID()}@example.test`,
        firstName: 'Integrity',
        lastName: 'Fixture',
        passwordHash: 'synthetic-fixture',
      },
    });
    const user = { sub: actor.id, role: actor.role };
    const { operations, visits, workflows } = services(db);
    const patientIds = [];
    const stockIds = [];
    const bedIds = [];
    async function encounter(patientId) {
      if (!patientId) {
        const patient = await db.patient.create({
          data: { firstName: 'Synthetic', lastName: 'Integrity' },
        });
        patientId = patient.id;
        patientIds.push(patientId);
      }
      return visits.create(
        { patientId, type: 'OUTPATIENT', reason: 'Synthetic fixture' },
        actor.id,
      );
    }
    async function bed() {
      const record = await workflows.bed(
        { ward: 'Synthetic', name: randomUUID() },
        user,
      );
      bedIds.push(record.id);
      return record.id;
    }
    const admit = (flows, visit, bedId) =>
      flows.admit(
        {
          visitId: visit.id,
          bedId,
          clinicianId: actor.id,
          reason: 'Synthetic observation',
        },
        user,
      );
    const status = (service, visit, next) =>
      service.updateStatus(visit.id, { status: next }, actor.id, actor.role);
    const transfer = (flows, admission, bedId) =>
      flows.transfer(
        admission.id,
        { bedId, reason: 'Synthetic transfer' },
        user,
      );
    const discharge = (flows, admission) =>
      flows.discharge(admission.id, { summary: 'Synthetic closure' }, user);
    async function race(left, right) {
      let arrivals = 0;
      let release;
      const together = new Promise((resolve) => {
        release = resolve;
      });
      const bind = (client) =>
        services({
          $transaction: (work, options) =>
            client.$transaction(async (tx) => {
              await tx.$queryRaw`SELECT txid_current_snapshot()::text AS snapshot`;
              if (++arrivals === 2) release();
              await together;
              return work(tx);
            }, options),
        });
      const outcomes = await Promise.allSettled([
        left(bind(db)),
        right(bind(competitor)),
      ]);
      const wins = outcomes.filter((outcome) => outcome.status === 'fulfilled');
      const losses = outcomes.filter(
        (outcome) => outcome.status === 'rejected',
      );
      assert.equal(
        wins.length,
        1,
        outcomes
          .map((outcome) => outcome.reason?.message ?? 'committed')
          .join(' | '),
      );
      assert.ok(
        [400, 409].includes(losses[0].reason.status),
        losses[0].reason.message,
      );
      return wins[0].value;
    }

    try {
      await t.test(
        'cancellation, archive and workflow event preservation',
        async () => {
          const ordinary = await encounter();
          await status(visits, ordinary, 'CANCELLED');
          await assert.rejects(
            visits.update(
              ordinary.id,
              { type: 'OUTPATIENT', reason: 'Replace history' },
              actor.id,
            ),
            { status: 409 },
          );
          await assert.rejects(
            db.visit.delete({ where: { id: ordinary.id } }),
            { code: 'P2003' },
          );
          assert.deepEqual(await visits.remove(ordinary.id, actor.id), {
            deleted: false,
            archived: true,
          });
          assert.equal((await visits.history(ordinary.id)).length, 2);
          const unused = await db.visit.create({
            data: {
              patientId: patientIds[0],
              createdById: actor.id,
              type: 'OUTPATIENT',
              reason: 'Unused import',
            },
          });
          assert.deepEqual(await visits.remove(unused.id, actor.id), {
            deleted: true,
          });
          assert.equal(
            (await new PatientsService(db).remove(patientIds[0], actor.id))
              .deleted,
            false,
          );
          const admitted = await encounter();
          const admission = await admit(workflows, admitted, await bed());
          await status(visits, admitted, 'IN_PROGRESS');
          await status(visits, admitted, 'REFERRED');
          await assert.rejects(status(visits, admitted, 'CANCELLED'), {
            status: 400,
          });
          await assert.rejects(visits.remove(admitted.id, actor.id), {
            status: 409,
          });
          await assert.rejects(
            visits.update(
              admitted.id,
              { type: 'OUTPATIENT', reason: 'Change visit type' },
              actor.id,
            ),
            { status: 409 },
          );
          assert.equal(
            (
              await db.admission.findUniqueOrThrow({
                where: { id: admission.id },
              })
            ).dischargedAt,
            null,
          );
          await status(visits, admitted, 'IN_PROGRESS');
          await discharge(workflows, admission);
          await assert.rejects(status(visits, admitted, 'CANCELLED'), {
            status: 400,
          });
          assert.equal(
            await db.admission.count({
              where: { bedId: admission.bedId, dischargedAt: null },
            }),
            0,
          );
          const archived = await encounter();
          await visits.remove(archived.id, actor.id);
          await assert.rejects(status(visits, archived, 'CANCELLED'), {
            status: 409,
          });
          await assert.rejects(
            operations.lab(
              { visitId: archived.id, testName: 'Archived request' },
              user,
            ),
            { status: 409 },
          );
        },
      );

      await t.test(
        'admit versus cancel, duplicate visit, patient and bed competition',
        async () => {
          for (let run = 0; run < 2; run++) {
            const visit = await encounter();
            const destination = await bed();
            await race(
              ({ workflows: f }) => admit(f, visit, destination),
              ({ visits: v }) => status(v, visit, 'CANCELLED'),
            );
            const state = await db.visit.findUniqueOrThrow({
              where: { id: visit.id },
              include: { admission: true },
            });
            assert.equal(
              state.status === 'CANCELLED',
              state.admission === null,
            );
            const same = await encounter();
            const beds = [await bed(), await bed()];
            await race(
              ({ workflows: f }) => admit(f, same, beds[0]),
              ({ workflows: f }) => admit(f, same, beds[1]),
            );
            assert.equal(
              await db.admission.count({
                where: { visitId: same.id, dischargedAt: null },
              }),
              1,
            );
            const first = await encounter();
            const second = await encounter();
            const shared = await bed();
            await race(
              ({ workflows: f }) => admit(f, first, shared),
              ({ workflows: f }) => admit(f, second, shared),
            );
            assert.equal(
              await db.admission.count({
                where: { bedId: shared, dischargedAt: null },
              }),
              1,
            );
            const patientVisit = await encounter();
            const patientId = patientIds.at(-1);
            const otherVisit = await encounter(patientId);
            const patientBeds = [await bed(), await bed()];
            await race(
              ({ workflows: f }) => admit(f, patientVisit, patientBeds[0]),
              ({ workflows: f }) => admit(f, otherVisit, patientBeds[1]),
            );
            assert.equal(
              await db.admission.count({
                where: { visit: { patientId }, dischargedAt: null },
              }),
              1,
            );
          }
        },
      );

      await t.test(
        'two transfers competing for a bed and transfer versus discharge',
        async () => {
          for (let run = 0; run < 2; run++) {
            const first = await admit(
              workflows,
              await encounter(),
              await bed(),
            );
            const second = await admit(
              workflows,
              await encounter(),
              await bed(),
            );
            const destination = await bed();
            const migrated = await race(
              ({ workflows: f }) => transfer(f, first, destination),
              ({ workflows: f }) => transfer(f, second, destination),
            );
            assert.equal(
              await db.admission.count({
                where: { bedId: destination, dischargedAt: null },
              }),
              1,
            );
            const nextBed = await bed();
            await race(
              ({ workflows: f }) => transfer(f, migrated, nextBed),
              ({ workflows: f }) => discharge(f, migrated),
            );
            const current = await db.admission.findUniqueOrThrow({
              where: { id: migrated.id },
              include: { visit: true },
            });
            assert.equal(
              current.visit.status === 'DISCHARGED',
              !!current.dischargedAt,
            );
            if (!current.dischargedAt) await discharge(workflows, current);
            assert.equal(
              await db.admission.count({
                where: { id: migrated.id, dischargedAt: null },
              }),
              0,
            );
            assert.equal(
              await db.admissionEvent.count({
                where: { admissionId: migrated.id, action: 'DISCHARGED' },
              }),
              1,
            );
            await assert.rejects(transfer(workflows, migrated, nextBed), {
              status: 409,
            });
          }
        },
      );

      await t.test(
        'finalization race preserves the original result and permits correction',
        async () => {
          const visit = await encounter();
          const order = await operations.lab(
            { visitId: visit.id, testName: 'Synthetic lab' },
            user,
          );
          await status(visits, visit, 'IN_PROGRESS');
          await status(visits, visit, 'COMPLETED');
          const final = await race(
            ({ operations: o }) => o.result(order.id, 'Alpha', user),
            ({ operations: o }) => o.result(order.id, 'Beta', user),
          );
          await assert.rejects(operations.result(order.id, 'Overwrite', user), {
            status: 409,
          });
          await workflows.amend(
            'labs',
            order.id,
            { text: 'Synthetic correction', reason: 'Verified correction' },
            user,
          );
          const saved = await db.labOrder.findUniqueOrThrow({
            where: { id: order.id },
            include: { amendments: true },
          });
          assert.equal(saved.result, final.result);
          assert.equal(saved.amendments.length, 1);
          assert.equal(
            await db.auditLog.count({
              where: {
                userId: actor.id,
                entityId: order.id,
                action: 'LAB_RESULTED',
              },
            }),
            1,
          );
        },
      );

      async function stock(quantity) {
        const item = await operations.stock(
          {
            name: 'Synthetic medicine',
            batch: randomUUID(),
            expiresAt: '2099-01-01',
            quantity,
            reorderLevel: 0,
          },
          user,
        );
        stockIds.push(item.id);
        return item.id;
      }
      const prescribe = (visit, stockItemId, quantity) =>
        operations.prescribe(
          {
            visitId: visit.id,
            stockItemId,
            quantity,
            instructions: 'Synthetic instructions',
          },
          user,
        );
      async function balance(id) {
        const item = await db.stockItem.findUniqueOrThrow({
          where: { id },
          include: { movements: true },
        });
        assert.equal(
          item.quantity,
          item.movements.reduce((sum, m) => sum + m.quantity, 0),
        );
        return item;
      }

      await t.test(
        'same prescription, shared stock, and adjustment races',
        async () => {
          for (let run = 0; run < 2; run++) {
            const visit = await encounter();
            const singleStock = await stock(3);
            const single = await prescribe(visit, singleStock, 3);
            await race(
              ({ operations: o }) => o.dispense(single.id, user),
              ({ operations: o }) => o.dispense(single.id, user),
            );
            const item = await balance(singleStock);
            assert.equal(item.quantity, 0);
            assert.equal(
              item.movements.filter((m) => m.prescriptionId === single.id)
                .length,
              1,
            );
            await assert.rejects(
              db.stockMovement.create({
                data: {
                  stockItemId: singleStock,
                  prescriptionId: single.id,
                  quantity: -3,
                  reason: 'Duplicate',
                  recordedBy: actor.id,
                },
              }),
              { code: 'P2002' },
            );
            await assert.rejects(
              db.stockItem.update({
                where: { id: singleStock },
                data: { quantity: -1 },
              }),
            );
            const shared = await stock(3);
            const first = await prescribe(visit, shared, 3);
            const second = await prescribe(visit, shared, 3);
            await race(
              ({ operations: o }) => o.dispense(first.id, user),
              ({ operations: o }) => o.dispense(second.id, user),
            );
            assert.equal((await balance(shared)).quantity, 0);
            assert.equal(
              await db.prescription.count({
                where: {
                  id: { in: [first.id, second.id] },
                  dispensedAt: { not: null },
                },
              }),
              1,
            );
            const adjusted = await stock(3);
            const rx = await prescribe(visit, adjusted, 3);
            const adjustment = { quantity: -3, reason: 'Synthetic adjustment' };
            await race(
              ({ operations: o }) => o.dispense(rx.id, user),
              ({ operations: o }) => o.movement(adjusted, adjustment, user),
            );
            assert.equal((await balance(adjusted)).quantity, 0);
            const manual = await stock(3);
            await race(
              ({ operations: o }) => o.movement(manual, adjustment, user),
              ({ operations: o }) => o.movement(manual, adjustment, user),
            );
            assert.equal((await balance(manual)).quantity, 0);
          }
        },
      );

      await t.test(
        'audit failure rolls back dispensing, stock and movement together',
        async () => {
          const id = await stock(4);
          const rx = await prescribe(await encounter(), id, 2);
          const failing = services({
            $transaction: (work, options) =>
              db.$transaction(
                (tx) =>
                  work(
                    new Proxy(tx, {
                      get(target, key) {
                        if (key === 'auditLog')
                          return {
                            create: async () => {
                              throw Error('Synthetic audit failure');
                            },
                          };
                        return Reflect.get(target, key);
                      },
                    }),
                  ),
                options,
              ),
          });
          await assert.rejects(
            failing.operations.dispense(rx.id, user),
            /Synthetic audit failure/,
          );
          assert.equal((await balance(id)).quantity, 4);
          assert.equal(
            await db.stockMovement.count({ where: { prescriptionId: rx.id } }),
            0,
          );
          assert.equal(
            (await db.prescription.findUniqueOrThrow({ where: { id: rx.id } }))
              .dispensedAt,
            null,
          );
        },
      );
    } finally {
      const scope = { visit: { createdById: actor.id } };
      await db.$transaction(async (tx) => {
        await tx.recordAmendment.deleteMany({
          where: { recordedBy: actor.id },
        });
        await tx.admissionEvent.deleteMany({ where: { recordedBy: actor.id } });
        await tx.admission.deleteMany({ where: scope });
        await tx.stockMovement.deleteMany({
          where: { stockItemId: { in: stockIds } },
        });
        await tx.prescription.deleteMany({ where: scope });
        await tx.stockItem.deleteMany({ where: { id: { in: stockIds } } });
        await tx.labOrder.deleteMany({ where: scope });
        await tx.workflowEvent.deleteMany({ where: scope });
        await tx.visit.deleteMany({ where: { createdById: actor.id } });
        await tx.patient.deleteMany({ where: { id: { in: patientIds } } });
        await tx.bed.deleteMany({ where: { id: { in: bedIds } } });
        await tx.auditLog.deleteMany({ where: { userId: actor.id } });
        await tx.user.delete({ where: { id: actor.id } });
      });
    }
  } finally {
    await Promise.all([db.$disconnect(), competitor.$disconnect()]);
  }
});
