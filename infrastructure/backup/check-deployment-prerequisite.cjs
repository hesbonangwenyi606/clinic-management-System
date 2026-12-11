#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { backupIdPattern, readManifest } = require('./backup-metadata.cjs');

function parseEnvironment(file) {
  const values = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Z][A-Z0-9_]*)=([^\r\n]*)$/.exec(line);
    if (!match) continue;
    if (values.has(match[1])) throw new Error('Duplicate deployment setting.');
    values.set(match[1], match[2]);
  }
  return (name) => values.get(name);
}

function verifyBackup(envFile, statePath) {
  const get = parseEnvironment(envFile);
  const required = [
    'CMS_BACKUP_DIRECTORY',
    'CMS_BACKUP_ENVIRONMENT',
    'CMS_BACKUP_MAX_AGE_SECONDS',
    'CMS_BACKUP_VERIFICATION_RECEIPT',
    'CMS_BACKUP_RECEIPT_SIGNATURE',
    'CMS_BACKUP_RECEIPT_KEYRING',
    'CMS_BACKUP_RECOVERY_KEY_FINGERPRINT',
    'CMS_BACKUP_VERIFICATION_MAX_AGE_SECONDS',
    'CMS_BACKUP_LATEST_MANIFEST',
    'CMS_PROD_DATABASE',
  ];
  const values = Object.fromEntries(required.map((name) => [name, get(name)]));
  if (Object.values(values).some((value) => !value))
    throw new Error('Required backup readiness configuration is missing.');
  const directory = fs.realpathSync(values.CMS_BACKUP_DIRECTORY);
  const selected = fs.realpathSync(values.CMS_BACKUP_LATEST_MANIFEST);
  const manifestName = path.basename(selected);
  const backupId = manifestName.replace(/\.manifest\.json$/, '');
  if (
    path.dirname(selected) !== directory ||
    !backupIdPattern.test(backupId) ||
    manifestName !== backupId + '.manifest.json'
  )
    throw new Error(
      'Backup manifest is outside the namespace or has an invalid name.',
    );
  const artifactPath = path.join(directory, backupId + '.dump.gpg');
  const manifest = readManifest(artifactPath, selected);
  const maxAge = Number(values.CMS_BACKUP_MAX_AGE_SECONDS);
  const created = Date.parse(manifest.createdAt);
  if (!Number.isSafeInteger(maxAge) || maxAge < 60 || maxAge > 31_536_000)
    throw new Error('Backup maximum age is invalid.');
  if (
    manifest.sourceEnvironment !== values.CMS_BACKUP_ENVIRONMENT ||
    manifest.database !== values.CMS_PROD_DATABASE ||
    manifest.recipientFingerprint !==
      values.CMS_BACKUP_RECOVERY_KEY_FINGERPRINT ||
    Date.now() - created > maxAge * 1000
  )
    throw new Error(
      'Backup artifact is stale or does not match the intended environment.',
    );

  const state = fs.existsSync(statePath)
    ? JSON.parse(fs.readFileSync(statePath, 'utf8'))
    : null;
  if (
    state &&
    (state.status !== 'active' ||
      state.database?.migrationFingerprint !== manifest.migrationFingerprint ||
      state.gitRevision !== manifest.applicationRevision)
  )
    throw new Error(
      'Backup migration fingerprint does not match the active release.',
    );
  if (
    !state &&
    manifest.migrationFingerprint !==
      get('CMS_BACKUP_BASELINE_MIGRATION_FINGERPRINT')
  )
    throw new Error(
      'Initial deployment requires a configured baseline migration fingerprint.',
    );

  const receiptPath = fs.realpathSync(values.CMS_BACKUP_VERIFICATION_RECEIPT);
  const signaturePath = fs.realpathSync(values.CMS_BACKUP_RECEIPT_SIGNATURE);
  const keyringPath = fs.realpathSync(values.CMS_BACKUP_RECEIPT_KEYRING);
  const signedReceipt = fs.readFileSync(receiptPath);
  try {
    execFileSync('gpgv', ['--keyring', keyringPath, signaturePath, '-'], {
      input: signedReceipt,
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 5000,
    });
  } catch {
    throw new Error('Backup evidence could not be authenticated.');
  }
  const receipt = JSON.parse(signedReceipt.toString('utf8'));
  const validUntil = Date.parse(receipt.validUntil);
  const verifiedAt = Date.parse(receipt.verifiedAt);
  const receiptMaxAge = Number(values.CMS_BACKUP_VERIFICATION_MAX_AGE_SECONDS);
  if (
    !Number.isSafeInteger(receiptMaxAge) ||
    receiptMaxAge < 86_400 ||
    receiptMaxAge > 31_536_000
  )
    throw new Error('Backup verification receipt age limit is invalid.');
  if (
    receipt.schemaVersion !== 1 ||
    receipt.result !== 'restore_verified' ||
    !backupIdPattern.test(receipt.testedBackupId) ||
    (receipt.testedBackupId === manifest.backupId &&
      receipt.testedCiphertextSha256 !== manifest.ciphertextSha256) ||
    !/^[a-f0-9]{64}$/.test(receipt.testedCiphertextSha256 ?? '') ||
    receipt.sourceEnvironment !== values.CMS_BACKUP_ENVIRONMENT ||
    receipt.database !== values.CMS_PROD_DATABASE ||
    receipt.migrationFingerprint !== manifest.migrationFingerprint ||
    receipt.gpgRecipientFingerprint !== manifest.recipientFingerprint ||
    receipt.recoveryKeyFingerprint !==
      values.CMS_BACKUP_RECOVERY_KEY_FINGERPRINT ||
    !Number.isFinite(verifiedAt) ||
    Date.now() - verifiedAt > receiptMaxAge * 1000 ||
    verifiedAt > Date.now() + 60_000 ||
    !Number.isFinite(validUntil) ||
    validUntil < Date.now() ||
    validUntil < verifiedAt ||
    validUntil > Date.now() + receiptMaxAge * 1000
  )
    throw new Error(
      'Signed restore verification receipt is missing, expired, or mismatched.',
    );
  return manifest.backupId;
}

if (require.main === module) {
  try {
    const [environment, state] = process.argv.slice(2);
    if (!environment || !state)
      throw new Error(
        'Usage: check-deployment-prerequisite.cjs <environment-file> <release-state>',
      );
    const id = verifyBackup(environment, state);
    console.log(`Verified backup prerequisite: ${id}`);
  } catch (error) {
    const reason =
      error instanceof SyntaxError || error.code
        ? 'Backup evidence could not be authenticated or read.'
        : error.message;
    console.error(`Deployment backup prerequisite rejected: ${reason}`);
    process.exit(1);
  }
}

module.exports = { verifyBackup };
