'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const image = (component) =>
  `ghcr.io/hesbonangwenyi606/clinic-management-system-${component}@sha256:${'a'.repeat(64)}`;

function start(t, status, images = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cms-boot-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const state = path.join(directory, 'state.json');
  const envFile = path.join(directory, 'production.env');
  const log = path.join(directory, 'docker.log');
  fs.writeFileSync(
    state,
    JSON.stringify({
      status,
      gitRevision: 'b'.repeat(40),
      images: {
        api: image('api'),
        worker: image('api'),
        web: image('web'),
        migration: image('migration'),
        ...images,
      },
    }),
  );
  fs.writeFileSync(
    envFile,
    'CMS_API_IMAGE=stale\nCMS_PROD_DATABASE=reviewed_database\n',
  );
  fs.writeFileSync(
    path.join(directory, 'docker'),
    `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> "$CMS_TEST_DOCKER_LOG"
[[ ! ${'\${CMS_API_IMAGE+x}'} ]]
if [[ "$1" == compose ]]; then
  if env | grep -Eq '^(CMS_PROD_DATABASE|CMS_SECRET_DIR|CMS_PROD_DOMAIN|CMS_PROD_ORIGIN|COMPOSE_PROFILES)='; then
    exit 17
  fi
  cat "$5" >> "$CMS_TEST_DOCKER_LOG"
  cat "$7" >> "$CMS_TEST_DOCKER_LOG"
fi
`,
    { mode: 0o700 },
  );

  const result = spawnSync(
    'bash',
    [
      path.resolve(
        __dirname,
        '../infrastructure/operations/start-deployed-stack.sh',
      ),
    ],
    {
      env: {
        PATH: `${directory}:${process.env.PATH}`,
        CMS_API_IMAGE: 'stale-environment-value',
        CMS_PROD_DATABASE: 'unexpected_database',
        CMS_SECRET_DIR: '/unexpected-secrets',
        CMS_PROD_DOMAIN: 'unexpected.invalid',
        CMS_PROD_ORIGIN: 'https://unexpected.invalid',
        COMPOSE_PROFILES: 'maintenance',
        CMS_DEPLOY_ENV_FILE: envFile,
        CMS_DEPLOY_STATE_FILE: state,
        CMS_DEPLOY_LOCK_FILE: path.join(directory, 'release.lock'),
        CMS_TEST_DOCKER_LOG: log,
      },
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  return {
    result,
    commands: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '',
  };
}

test('boot preserves verified image identities and starts ready dependencies first', (t) => {
  const { result, commands } = start(t, 'active');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(commands.includes(`CMS_API_IMAGE=${image('api')}`));
  assert.ok(commands.includes('CMS_PROD_DATABASE=reviewed_database'));
  assert.match(
    commands,
    /--pull never --wait --wait-timeout 75 db redis[\s\S]+--pull never --no-deps --wait --wait-timeout 75 api worker web nginx/,
  );
  assert.doesNotMatch(commands, /\b(run|bootstrap|migrate|down)\b/);
});

test('boot refuses incomplete deployment and changed worker identity before Docker', (t) => {
  for (const attempt of [
    start(t, 'migration_failed'),
    start(t, 'active', { worker: image('web') }),
  ]) {
    assert.notEqual(attempt.result.status, 0);
    assert.equal(attempt.commands, '');
  }
});
