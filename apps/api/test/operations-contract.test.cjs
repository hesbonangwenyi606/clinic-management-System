require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RequestMethod } = require('@nestjs/common');
const {
  METHOD_METADATA,
  PATH_METADATA,
  HEADERS_METADATA,
} = require('@nestjs/common/constants');
const {
  OperationsController,
} = require('../dist/operations/operations.controller');

test('operations controller keeps its v1 routes and credential response headers', () => {
  assert.equal(
    Reflect.getMetadata(PATH_METADATA, OperationsController),
    'operations',
  );
  const prototype = OperationsController.prototype;
  const actual = Object.getOwnPropertyNames(prototype).flatMap((name) => {
    if (name === 'constructor') return [];
    const handler = prototype[name];
    return [
      RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler)] +
        ' ' +
        Reflect.getMetadata(PATH_METADATA, handler),
    ];
  });
  const expected = [
    'GET portal',
    'POST expenses',
    'GET reports',
    'GET dashboard',
    'GET patient-flow',
    'GET role-access/:role',
    'GET access/menus',
    'PATCH access/menus',
    'PATCH role-access/:role',
    'GET audit-events',
    'GET audit-events/:id',
    'GET :area',
    'POST care',
    'POST labs',
    'POST labs/:id/result',
    'POST stock',
    'POST stock/:id/movements',
    'POST prescriptions',
    'POST prescriptions/:id/dispense',
    'POST invoices',
    'POST invoices/:id/payments',
    'POST appointments',
    'POST appointments/:id/status',
    'POST staff',
    'PATCH staff/:id',
    'DELETE staff/:id',
    'POST staff/:id/password',
    'POST staff/:id/reactivate',
    'PATCH staff/:id/menu',
    'POST staff/:id/role',
    'POST staff/:id/deactivate',
  ];
  assert.deepEqual(actual, expected);
  for (const name of ['staff', 'resetPassword']) {
    assert.deepEqual(Reflect.getMetadata(HEADERS_METADATA, prototype[name]), [
      { name: 'Cache-Control', value: 'no-store' },
    ]);
  }
});
