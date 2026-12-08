#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

function checkCompatibility(target, current) {
  if (!current) return { compatible: true, reason: 'initial deployment' };
  if (current.status !== 'active')
    throw new Error('current release is not active');
  const from = current.database?.migrationFingerprint;
  const to = target.database?.migrationFingerprint;
  if (!/^[a-f0-9]{64}$/.test(from ?? '') || !/^[a-f0-9]{64}$/.test(to ?? ''))
    throw new Error('current and target migration fingerprints are required');
  const oldContract = current.compatibility;
  const newContract = target.compatibility;
  const compatibleContracts =
    oldContract &&
    newContract &&
    [
      'workerContractFingerprint',
      'jobPayloadFingerprint',
      'outboxFormatFingerprint',
      'encryptionKeyId',
    ].every(
      (key) =>
        typeof oldContract[key] === 'string' &&
        oldContract[key] === newContract[key],
    );
  if (from !== to || !compatibleContracts) {
    const evidence = target.migrationCompatibility;
    if (
      evidence?.mode !== 'expand' ||
      evidence.verified !== true ||
      evidence.fromFingerprint !== from ||
      evidence.toFingerprint !== to ||
      typeof evidence.reviewedBy !== 'string' ||
      !evidence.reviewedBy.trim() ||
      Number.isNaN(Date.parse(evidence.reviewedAt)) ||
      evidence.workerContractVerified !== true ||
      evidence.jobPayloadCompatible !== true ||
      evidence.outboxCompatible !== true ||
      evidence.encryptionKeyCompatible !== true ||
      evidence.pendingReconciliationCompatible !== true ||
      evidence.financialPostingCompatible !== true ||
      evidence.auditPrivacyPreserved !== true
    )
      throw new Error(
        'verified expand and application compatibility approval is missing or does not match the current release',
      );
  }
  return { compatible: true };
}

if (require.main === module) {
  const [manifestPath, statePath] = process.argv.slice(2);
  if (!manifestPath || !statePath) {
    console.error('Usage: check-deploy-compatibility.cjs <manifest> <state>');
    process.exit(2);
  }
  try {
    const target = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const current = fs.existsSync(statePath)
      ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
      : null;
    checkCompatibility(target, current);
    console.log('Deployment compatibility evidence passed.');
  } catch (error) {
    console.error(
      `Deployment rejected safely: ${error instanceof Error ? error.message : 'invalid release evidence'}`,
    );
    process.exit(1);
  }
}

module.exports = { checkCompatibility };
