const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

test('published declarations match the runtime JSDoc', () => {
  const configPath = join(__dirname, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined);

  const { fileNames, options, errors } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    __dirname,
  );
  assert.deepEqual(errors, []);
  const program = ts.createProgram(fileNames, options);
  const files = new Map();
  const result = program.emit(undefined, (file, contents) =>
    files.set(resolve(file), contents),
  );
  assert.equal(result.emitSkipped, false);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(files.size, 1);

  const declaration = join(__dirname, 'index.d.ts');
  const published = readFileSync(declaration, 'utf8').replaceAll('\r\n', '\n');
  assert.equal(
    published,
    files.get(declaration),
    'Run pnpm --filter @cms/access types:generate and review the public type changes.',
  );
});
