'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const validator = path.join(root, 'scripts/validate-release-manifest.cjs');
const valid = () => ({
  schemaVersion: 1,
  releaseVersion: 'v1.2.3-rc.1',
  gitRevision: 'a'.repeat(40),
  sourceRepository:
    'https://github.com/hesbonangwenyi606/clinic-management-System',
  images: {
    web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
    api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
    worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
    migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
  },
  buildPlatform: 'linux/amd64',
  buildWorkflow:
    'hesbonangwenyi606/clinic-management-System/.github/workflows/release.yml',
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
    workflowRunId: '12345',
    status: 'passed',
    browserMilestones: 50,
  },
  provenance: {
    reference: {
      workflowRun:
        'https://github.com/hesbonangwenyi606/clinic-management-System/actions/runs/12345',
      imageSubjects: {
        web: `ghcr.io/hesbonangwenyi606/clinic-management-system-web@sha256:${'1'.repeat(64)}`,
        api: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
        worker: `ghcr.io/hesbonangwenyi606/clinic-management-system-api@sha256:${'2'.repeat(64)}`,
        migration: `ghcr.io/hesbonangwenyi606/clinic-management-system-migration@sha256:${'3'.repeat(64)}`,
      },
      manifestSubject: 'release-output/release-manifest.json',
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
});

function check(manifest) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-release-'));
  const file = path.join(dir, 'manifest.json');
  fs.writeFileSync(file, JSON.stringify(manifest));
  const result = spawnSync(process.execPath, [validator, file], {
    encoding: 'utf8',
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

test('accepts complete immutable release evidence', () =>
  assert.equal(check(valid()).status, 0));
for (const [name, change] of [
  [
    'missing digest',
    (m) => {
      delete m.images.web;
    },
  ],
  [
    'mutable tag',
    (m) => {
      m.images.web =
        'ghcr.io/hesbonangwenyi606/clinic-management-system-web:v1.2.3';
    },
  ],
  [
    'invalid version',
    (m) => {
      m.releaseVersion = 'latest';
    },
  ],
  [
    'numeric prerelease identifier with a leading zero',
    (m) => {
      m.releaseVersion = 'v1.2.3-rc.01';
    },
  ],
  [
    'empty prerelease identifier',
    (m) => {
      m.releaseVersion = 'v1.2.3-rc..1';
    },
  ],
  [
    'unexpected registry',
    (m) => {
      m.images.api = m.images.api.replace(
        'clinic-management-system-api',
        'other-api',
      );
    },
  ],
  [
    'inconsistent worker',
    (m) => {
      m.images.worker = m.images.web;
    },
  ],
  [
    'inconsistent source revision',
    (m) => {
      m.provenance.gitRevision = 'b'.repeat(40);
    },
  ],
  [
    'missing verification',
    (m) => {
      m.verification.status = 'pending';
    },
  ],
  [
    'failed security scan',
    (m) => {
      m.security.scanStatus = 'failed';
    },
  ],
  [
    'missing authenticated provenance policy',
    (m) => {
      m.provenance.attestationVerification = 'unverified';
    },
  ],
  [
    'incomplete browser verification',
    (m) => {
      m.verification.browserMilestones = 49;
    },
  ],
  [
    'expired exception',
    (m) => {
      m.security.exceptions = [
        {
          id: 'exception-1',
          advisory: 'GHSA-example',
          package: 'example',
          version: '1.0.0',
          component: 'api',
          severity: 'HIGH',
          reachability: 'not reached by request paths',
          mitigation: 'restricted process user',
          remediation: 'upgrade when compatible',
          owner: 'release-owner',
          reviewDate: new Date().toISOString(),
          expiresAt: '2000-01-01',
          approvedBy: 'release-owner',
          approvedAt: new Date().toISOString(),
          approved: true,
        },
      ];
    },
  ],
  [
    'incomplete security exception',
    (m) => {
      m.security.exceptions = [
        {
          id: 'exception-1',
          approved: true,
          expiresAt: '2099-01-01',
        },
      ];
    },
  ],
])
  test(`rejects ${name}`, () => {
    const manifest = valid();
    change(manifest);
    assert.notEqual(check(manifest).status, 0);
  });
