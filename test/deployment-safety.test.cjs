'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-deployment-safety-'));
const fakeBin = path.join(dir, 'bin');
fs.mkdirSync(fakeBin);
fs.writeFileSync(
  path.join(fakeBin, 'gh'),
  '#!/usr/bin/env bash\n[[ "$1 $2" == "auth status" || "$1 $2" == "attestation verify" ]]\n',
  { mode: 0o700 },
);
const testPath = `${fakeBin}:${process.env.PATH}`;
const manifest = path.join(dir, 'release.json');
const release = {
  schemaVersion: 1,
  releaseVersion: 'v1.2.3',
  gitRevision: 'a'.repeat(40),
  sourceRepository:
    'https://github.com/hesbonangwenyi606/clinic-management-System',
  buildPlatform: 'linux/amd64',
  buildWorkflow:
    'hesbonangwenyi606/clinic-management-System/.github/workflows/release.yml',
  images: {
    web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
    api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
    worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
    migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
  },
  database: {
    migrationCount: 33,
    latestMigration: '20261201000000_latest',
    migrationFingerprint: 'd'.repeat(64),
  },
  compatibility: {
    workerContractFingerprint: 'e'.repeat(64),
    jobPayloadFingerprint: 'f'.repeat(64),
    outboxFormatFingerprint: 'a'.repeat(64),
    encryptionKeyId: 'CMS_AUTH_EMAIL_OUTBOX_KEY',
    rollbackVerified: true,
    verificationMethod: 'sha256-of-worker-job-and-outbox-source-contracts',
  },
  verification: {
    workflowRunId: '123',
    status: 'passed',
    browserMilestones: 50,
  },
  provenance: {
    reference: {
      workflowRun: 'https://github.com/example/actions/runs/123',
      imageSubjects: {
        web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
        api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
        worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
        migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
      },
    },
    attestationVerification: 'required-before-deployment',
    gitRevision: 'a'.repeat(40),
    signerWorkflow:
      'hesbonangwenyi606/clinic-management-System/.github/workflows/release.yml',
    imageDigests: {
      web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
      api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
      worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
      migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
    },
  },
  security: {
    scanStatus: 'passed',
    sbomReference: {
      web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
      api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
      worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
      migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
    },
  },
  releaseCreatedAt: new Date().toISOString(),
};
fs.writeFileSync(manifest, JSON.stringify(release));

test('deployment validation fails before Docker when deployment configuration is absent', () => {
  const result = spawnSync(
    '/usr/bin/bash',
    [path.join(root, 'infrastructure/deployment/deploy.sh'), manifest],
    {
      cwd: root,
      env: {
        PATH: testPath,
        CMS_DEPLOY_ENV_FILE: path.join(dir, 'missing.env'),
        CMS_DEPLOY_LOCK_FILE: path.join(dir, 'deploy.lock'),
        CMS_DEPLOY_STATE_FILE: path.join(dir, 'state.json'),
      },
      encoding: 'utf8',
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Required release or deployment configuration is missing/,
  );
});

test('deployment releases its lock after a failed backup prerequisite', () => {
  const envFile = path.join(dir, 'complete.env');
  const compose = path.join(dir, 'compose.yaml');
  const backupCheck = path.join(dir, 'backup-check');
  const compatibilityCheck = path.join(dir, 'compatibility-check');
  const lock = path.join(dir, 'failed-deploy.lock');
  fs.writeFileSync(
    envFile,
    [
      'CMS_SECRET_DIR=/tmp/cms-test-secrets',
      'CMS_TLS_DIR=/tmp/cms-test-tls',
      'CMS_ACME_DIR=/tmp/cms-test-acme',
      'CMS_PROD_DATABASE=cms_prod',
      'CMS_PROD_DOMAIN=clinic.example.invalid',
      'CMS_PROD_ORIGIN=https://clinic.example.invalid',
      'CMS_NGINX_EDGE_IP=172.31.0.2',
      'CMS_EDGE_SUBNET=172.31.0.0/24',
      'CMS_SMTP_HOST=mail.example.invalid',
      'CMS_SMTP_FROM=no-reply@example.invalid',
    ].join('\n') + '\n',
  );
  fs.writeFileSync(compose, 'services: {}\n');
  fs.writeFileSync(backupCheck, '#!/usr/bin/env bash\nexit 1\n', {
    mode: 0o700,
  });
  fs.writeFileSync(compatibilityCheck, '#!/usr/bin/env bash\nexit 0\n', {
    mode: 0o700,
  });
  const result = spawnSync(
    'bash',
    [path.join(root, 'infrastructure/deployment/deploy.sh'), manifest],
    {
      cwd: root,
      env: {
        PATH: testPath,
        CMS_DEPLOY_ENV_FILE: envFile,
        CMS_DEPLOY_COMPOSE_FILE: compose,
        CMS_DEPLOY_LOCK_FILE: lock,
        CMS_DEPLOY_STATE_FILE: path.join(dir, 'failed-state.json'),
        CMS_DEPLOY_COMPATIBILITY_CHECK: compatibilityCheck,
        CMS_BACKUP_PREREQUISITE_CHECK: backupCheck,
      },
      encoding: 'utf8',
    },
  );
  assert.notEqual(result.status, 0);
  const acquired = spawnSync(
    'bash',
    [
      '-c',
      'source "$1"; cms_acquire_deployment_lock "$2"; echo acquired',
      'test-lock-release',
      path.join(root, 'infrastructure/deployment/lock.sh'),
      lock,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(acquired.status, 0, acquired.stderr);
  assert.match(acquired.stdout, /acquired/);
});

test('deployment compatibility checker rejects unapproved schema changes', () => {
  const {
    checkCompatibility,
  } = require('../scripts/check-deploy-compatibility.cjs');
  const target = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const current = {
    status: 'active',
    database: { migrationFingerprint: 'e'.repeat(64) },
    compatibility: target.compatibility,
  };
  assert.throws(
    () => checkCompatibility(target, current),
    /compatibility approval is missing/,
  );
  assert.deepEqual(checkCompatibility(target, null), {
    compatible: true,
    reason: 'initial deployment',
  });
  target.migrationCompatibility = {
    mode: 'expand',
    verified: true,
    fromFingerprint: current.database.migrationFingerprint,
    toFingerprint: target.database.migrationFingerprint,
    reviewedBy: 'synthetic-reviewer',
    reviewedAt: new Date().toISOString(),
    workerContractVerified: true,
    jobPayloadCompatible: true,
    outboxCompatible: true,
    encryptionKeyCompatible: true,
    pendingReconciliationCompatible: true,
    financialPostingCompatible: true,
    auditPrivacyPreserved: true,
  };
  assert.deepEqual(checkCompatibility(target, current), { compatible: true });
  target.migrationCompatibility.workerContractVerified = false;
  assert.throws(
    () => checkCompatibility(target, current),
    /compatibility approval/,
  );
});

test('deployment blocks when a previous release state is incomplete', () => {
  const envFile = path.join(dir, 'incomplete.env');
  const compose = path.join(dir, 'incomplete-compose.yaml');
  const state = path.join(dir, 'incomplete-state.json');
  fs.writeFileSync(
    envFile,
    [
      'CMS_SECRET_DIR=/tmp/cms-test-secrets',
      'CMS_TLS_DIR=/tmp/cms-test-tls',
      'CMS_ACME_DIR=/tmp/cms-test-acme',
      'CMS_PROD_DATABASE=cms_prod',
      'CMS_PROD_DOMAIN=clinic.example.invalid',
      'CMS_PROD_ORIGIN=https://clinic.example.invalid',
      'CMS_NGINX_EDGE_IP=172.31.0.2',
      'CMS_EDGE_SUBNET=172.31.0.0/24',
      'CMS_SMTP_HOST=mail.example.invalid',
      'CMS_SMTP_FROM=no-reply@example.invalid',
    ].join('\n') + '\n',
  );
  fs.writeFileSync(compose, 'services: {}\n');
  fs.writeFileSync(state, JSON.stringify({ status: 'migration_failed' }));
  const result = spawnSync(
    'bash',
    [path.join(root, 'infrastructure/deployment/deploy.sh'), manifest],
    {
      cwd: root,
      env: {
        PATH: testPath,
        CMS_DEPLOY_ENV_FILE: envFile,
        CMS_DEPLOY_COMPOSE_FILE: compose,
        CMS_DEPLOY_LOCK_FILE: path.join(dir, 'incomplete.lock'),
        CMS_DEPLOY_STATE_FILE: state,
      },
      encoding: 'utf8',
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /prior deployment is incomplete/);
});

test('deployment lock rejects a concurrent holder', async () => {
  const lock = path.join(dir, 'exclusive.lock');
  const command = `set -e; source "$1"; cms_acquire_deployment_lock "$2"; echo acquired; sleep 1`;
  const holder = spawn(
    'bash',
    [
      '-c',
      command,
      'test-lock',
      path.join(root, 'infrastructure/deployment/lock.sh'),
      lock,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await new Promise((resolve, reject) => {
    holder.stdout.once('data', resolve);
    holder.once('error', reject);
    holder.once(
      'exit',
      (code) =>
        code !== null && reject(new Error(`lock holder exited early: ${code}`)),
    );
  });
  const contender = spawnSync(
    'bash',
    [
      '-c',
      command.replace('; echo acquired; sleep 1', ''),
      'test-lock',
      path.join(root, 'infrastructure/deployment/lock.sh'),
      lock,
    ],
    { encoding: 'utf8' },
  );
  assert.notEqual(contender.status, 0);
  assert.match(contender.stderr, /Another deployment or rollback holds/);
  await new Promise((resolve, reject) =>
    holder.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`lock holder exited: ${code}`)),
    ),
  );
});

test('rollback acquires the deployment lock before checking release state', async () => {
  const lock = path.join(dir, 'rollback-exclusive.lock');
  const state = path.join(dir, 'rollback-state.json');
  fs.writeFileSync(
    state,
    JSON.stringify({ status: 'active', gitRevision: 'b'.repeat(40) }),
  );
  const command = `set -e; source "$1"; cms_acquire_deployment_lock "$2"; echo acquired; sleep 1`;
  const holder = spawn(
    'bash',
    [
      '-c',
      command,
      'test-lock',
      path.join(root, 'infrastructure/deployment/lock.sh'),
      lock,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  await new Promise((resolve, reject) => {
    holder.stdout.once('data', resolve);
    holder.once('error', reject);
    holder.once('exit', (code) =>
      code !== null
        ? reject(new Error(`lock holder exited early: ${code}`))
        : null,
    );
  });
  const contender = spawnSync(
    'bash',
    [path.join(root, 'infrastructure/deployment/rollback.sh'), manifest],
    {
      cwd: root,
      env: {
        PATH: testPath,
        CMS_DEPLOY_LOCK_FILE: lock,
        CMS_DEPLOY_STATE_FILE: state,
      },
      encoding: 'utf8',
    },
  );
  assert.notEqual(contender.status, 0);
  assert.match(contender.stderr, /Another deployment or rollback holds/);
  await new Promise((resolve, reject) =>
    holder.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`lock holder exited: ${code}`)),
    ),
  );
});

test('rollback compatibility requires identical schema and verified worker/job/key contracts', () => {
  const {
    checkCompatibility,
  } = require('../scripts/check-rollback-compatibility.cjs');
  const fingerprint = 'a'.repeat(64);
  const compatibility = {
    workerContractFingerprint: 'b'.repeat(64),
    jobPayloadFingerprint: 'c'.repeat(64),
    outboxFormatFingerprint: 'f'.repeat(64),
    encryptionKeyId: 'synthetic-key-id',
    encryptionKeyFingerprint: '9'.repeat(64),
    rollbackVerified: true,
    verificationMethod: 'sha256-of-worker-job-and-outbox-source-contracts',
  };
  const target = {
    gitRevision: 'a'.repeat(40),
    database: { migrationFingerprint: fingerprint },
    compatibility: { ...compatibility },
  };
  const state = {
    status: 'active',
    gitRevision: 'b'.repeat(40),
    database: { migrationFingerprint: fingerprint },
    compatibility: { ...compatibility },
    previous: {
      gitRevision: target.gitRevision,
      compatibility: { ...compatibility },
    },
  };
  assert.deepEqual(checkCompatibility(target, state), { compatible: true });
  assert.match(
    checkCompatibility(
      { ...target, database: { migrationFingerprint: 'd'.repeat(64) } },
      state,
    ).reason,
    /fingerprints differ/,
  );
  assert.match(
    checkCompatibility(
      {
        ...target,
        compatibility: {
          ...compatibility,
          workerContractFingerprint: 'e'.repeat(64),
        },
      },
      state,
    ).reason,
    /workerContractFingerprint differs/,
  );
  assert.match(
    checkCompatibility(
      { ...target, compatibility: { ...compatibility, encryptionKeyId: '' } },
      state,
    ).reason,
    /encryptionKeyId/,
  );
  assert.match(
    checkCompatibility(
      {
        ...target,
        compatibility: { ...compatibility, rollbackVerified: false },
      },
      state,
    ).reason,
    /verification is missing/,
  );
  const rotated = {
    ...state,
    compatibility: {
      ...compatibility,
      encryptionKeyFingerprint: '8'.repeat(64),
    },
  };
  assert.match(
    checkCompatibility(target, rotated).reason,
    /encryption key changed/,
  );
  assert.match(
    checkCompatibility(target, { ...state, previous: null }).reason,
    /deployment history/,
  );
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
