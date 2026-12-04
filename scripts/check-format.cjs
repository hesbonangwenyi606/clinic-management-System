const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const baseline = require('../.prettier-baseline.json');

const root = resolve(__dirname, '..');
const prettier = require.resolve('prettier/bin/prettier.cjs');
const result = spawnSync(
  process.execPath,
  [prettier, '--list-different', '.'],
  {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  },
);

if (
  result.error ||
  result.status === null ||
  result.status > 1 ||
  result.stderr
) {
  console.error(result.error ?? result.stderr ?? 'Prettier failed');
  process.exit(1);
}

const different = result.stdout.trim().split(/\r?\n/).filter(Boolean);
const regressions = different.filter((file) => {
  const contents = readFileSync(resolve(root, file), 'utf8').replace(
    /\r\n/g,
    '\n',
  );
  const fingerprint = createHash('sha256').update(contents).digest('hex');
  return baseline[file.replaceAll('\\', '/')] !== fingerprint;
});

console.log(
  `Prettier found ${different.length - regressions.length} unchanged legacy file(s).`,
);
if (regressions.length) {
  console.error(
    'Run Prettier on these new or changed files:\n' + regressions.join('\n'),
  );
  process.exitCode = 1;
}
