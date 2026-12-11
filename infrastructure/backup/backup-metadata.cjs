'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const backupIdPattern = /^\d{8}T\d{6}Z-[a-f0-9]{12}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const revisionPattern = /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
const fingerprintPattern = /^(?:[A-F0-9]{40}|[A-F0-9]{64})$/;
const databasePattern = /^[a-z][a-z0-9_]{0,62}$/;
const environmentPattern = /^[a-z][a-z0-9-]{0,39}$/;

function digestFile(file) {
  const handle = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW,
  );
  try {
    const stat = fs.fstatSync(handle);
    if (!stat.isFile() || stat.size < 1)
      throw new Error('Invalid artifact file.');
    const digest = crypto.createHash('sha256');
    const buffer = Buffer.alloc(1024 * 1024);
    let bytes;
    while ((bytes = fs.readSync(handle, buffer, 0, buffer.length)) > 0)
      digest.update(buffer.subarray(0, bytes));
    return { size: stat.size, digest: digest.digest('hex') };
  } finally {
    fs.closeSync(handle);
  }
}

function writeConnection(secret, database, scratch, requiredUser) {
  const stat = fs.lstatSync(secret);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw new Error('Database URL file must be a private regular file.');
  const url = new URL(fs.readFileSync(secret, 'utf8').trim());
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const port = url.port || '5432';
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !databasePattern.test(database) ||
    decodeURIComponent(url.pathname.slice(1)) !== database ||
    !host ||
    !user ||
    !password ||
    (requiredUser && user !== requiredUser) ||
    [host, user, password].some((value) => /[\x00-\x1F\x7F]/.test(value)) ||
    url.hash ||
    [...url.searchParams.keys()].some((key) => key !== 'sslmode')
  )
    throw new Error('Database target is invalid.');
  const sslmode =
    url.searchParams.get('sslmode') ||
    (['localhost', '127.0.0.1', '::1'].includes(host)
      ? 'disable'
      : 'verify-full');
  if (
    sslmode !== 'verify-full' &&
    !(sslmode === 'disable' && ['localhost', '127.0.0.1', '::1'].includes(host))
  )
    throw new Error('Database transport security settings are invalid.');
  const escape = (value) =>
    value.replaceAll('\\', '\\\\').replaceAll(':', '\\:');
  fs.writeFileSync(
    path.join(scratch, 'pgpass'),
    [host, port, database, user, password].map(escape).join(':') + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  process.stdout.write([host, port, database, user, sslmode].join('\n') + '\n');
}

function migrationEvidence(file, migrationDirectory) {
  const history =
    file === '-' ? null : JSON.parse(fs.readFileSync(file, 'utf8'));
  const names = fs
    .readdirSync(migrationDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  if (
    names.length === 0 ||
    (file !== '-' &&
      (!Array.isArray(history) || history.length !== names.length))
  )
    throw new Error('Migration history is incomplete or incompatible.');
  const fingerprint = crypto.createHash('sha256');
  for (const [index, name] of names.entries()) {
    const raw = fs.readFileSync(
      path.join(migrationDirectory, name, 'migration.sql'),
    );
    const checksum = crypto.createHash('sha256').update(raw).digest('hex');
    if (history) {
      const item = history[index];
      if (
        item?.name !== name ||
        item.checksum !== checksum ||
        item.finished !== true
      )
        throw new Error(
          'Migration history differs from the trusted repository.',
        );
    }
    fingerprint.update(name).update('\0').update(raw);
  }
  return fingerprint.digest('hex');
}

function readManifest(
  artifact,
  manifestFile = artifact.replace(/\.dump\.gpg$/, '.manifest.json'),
) {
  if (manifestFile === artifact || !fs.lstatSync(manifestFile).isFile())
    throw new Error('Invalid manifest path.');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const { size, digest } = digestFile(artifact);
  const created = Date.parse(manifest.createdAt);
  const completed = Date.parse(manifest.completedAt);
  const uploaded = Date.parse(manifest.offsiteVerifiedAt);
  if (
    manifest.schemaVersion !== 1 ||
    !backupIdPattern.test(manifest.backupId) ||
    typeof manifest.sourceEnvironment !== 'string' ||
    !environmentPattern.test(manifest.sourceEnvironment) ||
    typeof manifest.database !== 'string' ||
    !databasePattern.test(manifest.database) ||
    manifest.method !== 'pg_dump-custom+gpg-public-key' ||
    !/^\d+\.\d+(?:\.\d+)?$/.test(manifest.postgresVersion) ||
    !hashPattern.test(manifest.migrationFingerprint) ||
    !revisionPattern.test(manifest.applicationRevision) ||
    manifest.encryption !== 'OpenPGP AES256 with integrity protection' ||
    manifest.archiveVerified !== true ||
    !fingerprintPattern.test(manifest.recipientFingerprint) ||
    manifest.artifact !== manifest.backupId + '.dump.gpg' ||
    manifest.artifact !== path.basename(artifact) ||
    typeof manifest.offsiteReference !== 'string' ||
    !/^[a-zA-Z0-9_-]+:[a-zA-Z0-9_-][a-zA-Z0-9_./-]+$/.test(
      manifest.offsiteReference,
    ) ||
    manifest.offsiteReference.includes('..') ||
    !manifest.offsiteReference.endsWith('/' + manifest.artifact) ||
    manifest.artifactBytes !== size ||
    manifest.ciphertextSha256 !== digest ||
    manifest.status !== 'offsite_verified' ||
    !Number.isFinite(created) ||
    !Number.isFinite(completed) ||
    !Number.isFinite(uploaded) ||
    created > completed ||
    completed > uploaded ||
    uploaded > Date.now() + 60_000
  )
    throw new Error('Manifest fields or ciphertext integrity check failed.');
  return manifest;
}

if (require.main === module) {
  const [action, ...args] = process.argv.slice(2);
  try {
    if (action === 'connection') writeConnection(...args);
    else if (action === 'migration')
      process.stdout.write(migrationEvidence(...args));
    else if (action === 'manifest')
      process.stdout.write(JSON.stringify(readManifest(...args)));
    else throw new Error('Invalid backup metadata command.');
  } catch {
    console.error('Backup metadata validation failed.');
    process.exitCode = 1;
  }
}

module.exports = { backupIdPattern, digestFile, readManifest };
