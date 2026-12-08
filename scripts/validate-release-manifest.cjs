'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isReleaseVersion } = require('./release-version.cjs');

const fail = (message) => {
  console.error(`Invalid release manifest: ${message}`);
  process.exit(1);
};

const filename = process.argv[2];
if (!filename)
  fail('usage: node scripts/validate-release-manifest.cjs <manifest.json>');
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(path.resolve(filename), 'utf8'));
} catch {
  fail('file is missing or is not valid JSON');
}

const repository =
  process.env.CMS_RELEASE_REPOSITORY ??
  'ghcr.io/hesbonangwenyi606/clinic-management-system';
const sourceRepository =
  process.env.CMS_RELEASE_SOURCE_REPOSITORY ??
  'https://github.com/hesbonangwenyi606/clinic-management-System';
if (manifest.schemaVersion !== 1) fail('unsupported schemaVersion');
if (!isReleaseVersion(manifest.releaseVersion))
  fail('releaseVersion must be SemVer with a v prefix');
if (!/^[a-f0-9]{40}$/.test(manifest.gitRevision ?? ''))
  fail('gitRevision must be a full lowercase Git SHA');
if (manifest.sourceRepository !== sourceRepository)
  fail('unexpected source repository');
for (const component of ['web', 'api', 'migration']) {
  const ref = manifest.images?.[component];
  if (
    typeof ref !== 'string' ||
    !ref.startsWith(`${repository}-${component}@sha256:`) ||
    !/^[a-f0-9]{64}$/.test(ref.split('@sha256:')[1] ?? '')
  )
    fail(
      `${component} must use the expected registry repository and an immutable sha256 digest`,
    );
}
if (manifest.images.api !== manifest.images.worker)
  fail('worker must reference the exact API image digest');
if (
  !Number.isInteger(manifest.database?.migrationCount) ||
  manifest.database.migrationCount < 1 ||
  typeof manifest.database.latestMigration !== 'string' ||
  !manifest.database.latestMigration
)
  fail('database migration evidence is incomplete');
if (
  !manifest.verification ||
  manifest.verification.status !== 'passed' ||
  !/^[1-9]\d*$/.test(String(manifest.verification.workflowRunId))
)
  fail('passed verification workflow evidence is required');
if (
  !manifest.provenance?.reference?.workflowRun ||
  manifest.provenance?.attestationVerification !== 'required-before-deployment'
)
  fail(
    'provenance reference and authenticated deployment verification policy are required',
  );
if (manifest.provenance.gitRevision !== manifest.gitRevision)
  fail('provenance revision does not match release revision');
if (
  !manifest.buildWorkflow ||
  manifest.provenance.signerWorkflow !== manifest.buildWorkflow ||
  manifest.buildPlatform !== 'linux/amd64'
)
  fail('trusted build workflow and platform evidence are required');
for (const component of ['web', 'api', 'worker', 'migration']) {
  if (
    manifest.provenance.reference.imageSubjects?.[component] !==
      manifest.images[component] ||
    manifest.provenance.imageDigests?.[component] !==
      manifest.images[component] ||
    manifest.security.sbomReference?.[component] !== manifest.images[component]
  )
    fail(
      `${component} provenance and SBOM references must match its image digest`,
    );
}
if (
  !/^[a-f0-9]{64}$/.test(manifest.database?.migrationFingerprint ?? '') ||
  manifest.verification.browserMilestones !== 50
)
  fail('migration fingerprint and all 50 browser milestones are required');
if (
  !/^[a-f0-9]{64}$/.test(
    manifest.compatibility?.workerContractFingerprint ?? '',
  ) ||
  !/^[a-f0-9]{64}$/.test(manifest.compatibility?.jobPayloadFingerprint ?? '') ||
  !/^[a-f0-9]{64}$/.test(
    manifest.compatibility?.outboxFormatFingerprint ?? '',
  ) ||
  manifest.compatibility?.encryptionKeyId !== 'CMS_AUTH_EMAIL_OUTBOX_KEY' ||
  manifest.compatibility?.rollbackVerified !== true ||
  manifest.compatibility?.verificationMethod !==
    'sha256-of-worker-job-and-outbox-source-contracts'
)
  fail(
    'worker, queue, outbox and encryption-key compatibility evidence is incomplete',
  );
if (
  manifest.security?.scanStatus !== 'passed' ||
  !manifest.security?.sbomReference
)
  fail('security scan result and SBOM reference are required');
for (const exception of manifest.security.exceptions ?? []) {
  if (
    !exception.id ||
    !exception.advisory ||
    !exception.package ||
    !exception.version ||
    !exception.component ||
    !['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(exception.severity) ||
    !exception.reachability ||
    !exception.mitigation ||
    !exception.remediation ||
    !exception.owner ||
    Number.isNaN(Date.parse(exception.reviewDate)) ||
    !exception.expiresAt ||
    Date.parse(exception.expiresAt) <= Date.now() ||
    !exception.approvedBy ||
    Number.isNaN(Date.parse(exception.approvedAt)) ||
    exception.approved !== true
  )
    fail(
      'security exceptions require advisory, scope, severity, mitigation, owner, review, approval and a future expiry',
    );
}
if (
  !manifest.releaseCreatedAt ||
  Number.isNaN(Date.parse(manifest.releaseCreatedAt))
)
  fail('releaseCreatedAt must be an ISO timestamp');
console.log(
  `Release manifest valid: ${manifest.releaseVersion} ${manifest.gitRevision}`,
);
