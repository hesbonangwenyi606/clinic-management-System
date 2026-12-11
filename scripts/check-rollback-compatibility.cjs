#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

function readJson(filename) {
  return JSON.parse(fs.readFileSync(filename, 'utf8'));
}

function checkCompatibility(target, current) {
  const fail = (reason) => ({ compatible: false, reason });
  if (target.gitRevision === current.gitRevision)
    return fail('selected rollback is already active');
  const old = current.compatibility;
  const next = target.compatibility;
  if (!old || !next) return fail('compatibility evidence is missing');
  if (
    !/^[a-f0-9]{64}$/.test(current.database?.migrationFingerprint ?? '') ||
    current.database.migrationFingerprint !==
      target.database?.migrationFingerprint
  )
    return fail('database migration fingerprints differ');
  const required = [
    'workerContractFingerprint',
    'jobPayloadFingerprint',
    'outboxFormatFingerprint',
    'encryptionKeyId',
  ];
  for (const key of required) {
    if (typeof old[key] !== 'string' || !old[key])
      return fail(`current ${key} evidence is missing`);
    if (old[key] !== next[key]) return fail(`${key} differs`);
  }
  if (
    old.rollbackVerified !== true ||
    next.rollbackVerified !== true ||
    old.verificationMethod !==
      'sha256-of-worker-job-and-outbox-source-contracts' ||
    next.verificationMethod !==
      'sha256-of-worker-job-and-outbox-source-contracts'
  )
    return fail('explicit rollback compatibility verification is missing');
  let prior = current.previous;
  let deployedTarget;
  while (prior && typeof prior === 'object') {
    if (prior.gitRevision === target.gitRevision) {
      deployedTarget = prior;
      break;
    }
    prior = prior.previous;
  }
  if (!deployedTarget)
    return fail('target release is not present in verified deployment history');
  if (
    !/^[a-f0-9]{64}$/.test(old.encryptionKeyFingerprint ?? '') ||
    deployedTarget.compatibility?.encryptionKeyFingerprint !==
      old.encryptionKeyFingerprint
  )
    return fail('outbox encryption key changed since the target release');
  return { compatible: true };
}

if (require.main === module) {
  const [targetPath, statePath] = process.argv.slice(2);
  if (!targetPath || !statePath) {
    console.error(
      'Usage: check-rollback-compatibility.cjs <target-manifest.json> <current-release-state.json>',
    );
    process.exit(2);
  }
  try {
    const target = readJson(targetPath);
    const state = readJson(statePath);
    if (state.status !== 'active')
      throw new Error('current release state is not active');
    const result = checkCompatibility(target, state);
    if (!result.compatible) throw new Error(result.reason);
    console.log('Rollback compatibility evidence passed.');
  } catch (error) {
    console.error(
      `Rollback rejected safely: ${error instanceof Error ? error.message : 'invalid release evidence'}`,
    );
    process.exit(1);
  }
}

module.exports = { checkCompatibility };
