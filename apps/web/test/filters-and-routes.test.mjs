import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  departmentQuery,
  departmentStatus,
} from '../src/features/departments/filters.ts';
import {
  departmentPath,
  workspaceRoute,
} from '../src/features/workspace/routes.ts';

test('all statuses omits the empty exact-match filter for laboratory and appointments', () => {
  for (const area of ['labs', 'appointments']) {
    const values = { page: 1, search: '', status: '', department: area };
    const params = new URLSearchParams(departmentQuery(area, values));
    assert.equal(params.has('status'), false);
    const status = area === 'labs' ? 'RESULTED' : 'BOOKED';
    assert.equal(
      new URLSearchParams(departmentQuery(area, { ...values, status })).get(
        'status',
      ),
      status,
    );
    assert.equal(
      new URLSearchParams(
        departmentQuery(area, { ...values, status: 'unknown' }),
      ).has('status'),
      false,
    );
  }
});

test('department URLs normalize unsupported filters and keep pagination and department scope', () => {
  assert.equal(departmentStatus('laboratory', 'RESULTED'), '');
  assert.equal(departmentStatus('appointments', 'RESULTED'), '');
  assert.equal(
    departmentQuery('care', {
      page: 2,
      search: 'sample',
      department: 'recovery',
      status: '',
    }),
    'page=2&pageSize=50&search=sample&department=RECOVERY',
  );
});

test('workspace aliases and department URLs resolve without trusting arbitrary route keys', () => {
  assert.equal(workspaceRoute('/').tab, 'dashboard');
  assert.equal(workspaceRoute('/patients').tab, 'desk');
  assert.equal(workspaceRoute('/visits').tab, 'desk');
  assert.equal(workspaceRoute('/portal').tab, 'portal');
  assert.deepEqual(workspaceRoute('/laboratory'), {
    tab: 'departments',
    department: 'labs',
  });
  assert.equal(workspaceRoute('/invalid').tab, 'unknown');
  assert.equal(departmentPath('__proto__'), undefined);
});
