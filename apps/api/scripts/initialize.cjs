const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');

for (const task of ['db:deploy', 'db:seed']) {
  const result = spawnSync('pnpm', ['--filter', '@cms/api', 'run', task], {
    cwd: resolve(__dirname, '../../..'),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
