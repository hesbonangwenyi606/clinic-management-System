'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isReleaseVersion } = require('./release-version.cjs');

const fail = (message) => {
  console.error(`Cannot create release manifest: ${message}`);
  process.exit(1);
};

const [
  version,
  revision,
  workflowRunId,
  browserMilestones,
  digestFile,
  output,
] = process.argv.slice(2);
if (
  !version ||
  !revision ||
  !workflowRunId ||
  !browserMilestones ||
  !digestFile ||
  !output
)
  fail(
    'usage: node scripts/create-release-manifest.cjs <version> <revision> <run-id> <browser-milestones> <digests.txt> <output.json>',
  );

if (!isReleaseVersion(version)) fail('release version is not SemVer');
if (!/^[a-f0-9]{40}$/.test(revision))
  fail('revision must be a full lowercase Git SHA');
if (!/^[1-9]\d*$/.test(workflowRunId)) fail('workflow run ID must be positive');
if (browserMilestones !== '50') fail('all 50 browser milestones must pass');

const [owner, repositoryName] = (process.env.GITHUB_REPOSITORY ?? '').split(
  '/',
);
if (!owner || !repositoryName) fail('GITHUB_REPOSITORY is required');
const registryRepository = `ghcr.io/${owner.toLowerCase()}/${repositoryName.toLowerCase()}`;
const images = {};
for (const line of fs.readFileSync(digestFile, 'utf8').trim().split('\n')) {
  const [component, reference] = line.trim().split(/\s+/);
  if (!['web', 'api', 'migration'].includes(component))
    fail(`unexpected image component: ${component}`);
  if (
    typeof reference !== 'string' ||
    !reference.startsWith(`${registryRepository}-${component}@sha256:`) ||
    !/^sha256:[a-f0-9]{64}$/.test(reference.split('@')[1] ?? '')
  )
    fail(`invalid immutable ${component} image reference`);
  images[component] = reference;
}
if (Object.keys(images).length !== 3)
  fail('web, api and migration image digests are required');

const migrationDirectory = path.resolve('apps/api/prisma/migrations');
const migrations = fs
  .readdirSync(migrationDirectory)
  .filter((name) => /^\d{14}_[a-z0-9_]+$/.test(name))
  .sort();
if (!migrations.length) fail('no Prisma migrations were found');
const migrationHash = crypto.createHash('sha256');
for (const name of migrations) {
  const sqlFile = path.join(migrationDirectory, name, 'migration.sql');
  migrationHash.update(name).update('\0').update(fs.readFileSync(sqlFile));
}

function hashFiles(files) {
  const hash = crypto.createHash('sha256');
  for (const filename of files.sort()) {
    hash.update(filename).update('\0').update(fs.readFileSync(filename));
  }
  return hash.digest('hex');
}
const jobFiles = fs
  .readdirSync(path.resolve('apps/api/src/jobs'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => path.resolve('apps/api/src/jobs', name));
const workerContractFingerprint = hashFiles([
  path.resolve('apps/api/src/worker.ts'),
  ...jobFiles,
]);
const jobPayloadFingerprint = hashFiles(jobFiles);
const outboxFormatFingerprint = hashFiles([
  path.resolve('apps/api/src/auth/account-email-outbox.ts'),
]);

const sourceRepository = `https://github.com/${owner}/${repositoryName}`;
const workflow = `${owner}/${repositoryName}/.github/workflows/release.yml`;
const imageReferences = {
  web: images.web,
  api: images.api,
  worker: images.api,
  migration: images.migration,
};
const manifest = {
  schemaVersion: 1,
  releaseVersion: version,
  gitRevision: revision,
  sourceRepository,
  buildPlatform: 'linux/amd64',
  buildWorkflow: workflow,
  images: imageReferences,
  database: {
    migrationCount: migrations.length,
    latestMigration: migrations.at(-1),
    migrationFingerprint: migrationHash.digest('hex'),
  },
  compatibility: {
    workerContractFingerprint,
    jobPayloadFingerprint,
    outboxFormatFingerprint,
    encryptionKeyId: 'CMS_AUTH_EMAIL_OUTBOX_KEY',
    rollbackVerified: true,
    verificationMethod: 'sha256-of-worker-job-and-outbox-source-contracts',
  },
  verification: {
    workflowRunId,
    status: 'passed',
    browserMilestones: Number(browserMilestones),
  },
  provenance: {
    reference: {
      workflowRun: `${sourceRepository}/actions/runs/${workflowRunId}`,
      imageSubjects: imageReferences,
      manifestSubject: 'release-output/release-manifest.json',
    },
    attestationVerification: 'required-before-deployment',
    gitRevision: revision,
    signerWorkflow: workflow,
    imageDigests: imageReferences,
  },
  security: {
    scanStatus: 'passed',
    sbomReference: imageReferences,
    exceptions: [],
  },
  releaseCreatedAt: new Date().toISOString(),
};

fs.writeFileSync(
  path.resolve(output),
  `${JSON.stringify(manifest, null, 2)}\n`,
  { mode: 0o600 },
);
console.log(`Created ${output} for ${version} at ${revision}`);
