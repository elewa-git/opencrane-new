/** @file Verify that the dependency check distinguishes shared test helpers from app source. */

import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const execute = promisify(execFile);
const repository = resolve(import.meta.dirname, '../../../..');

/** Record the production baseline so only the rules for tests can refuse this fixture. */
async function recordFixtureBaseline(directory: string)
{
  const applications = [
    'apps/agent-gateway/src', 'apps/approver/src', 'apps/computer/src',
    'apps/ops/src', 'apps/server/src', 'apps/web/src', 'libs',
  ];
  const args = [
    ...applications, '--config', '.dependency-cruiser.cjs', '--output-type', 'baseline',
  ];
  const options = { cwd: directory, encoding: 'utf8' as const };
  const result = await execute('node_modules/.bin/depcruise', args, options);
  await writeFile(join(directory, '.dependency-cruiser-known-violations.json'), result.stdout);
}

const server = 'server';
const computer = 'computer';
const applications = ['agent-gateway', computer, 'approver', 'ops', server, 'web'];

/** Give each app its own source and a test, with a single shared bridge helper. */
async function createRepository(directory: string)
{
  const packageText = await readFile(join(repository, 'package.json'), 'utf8');
  await writeFile(join(directory, 'package.json'), packageText);
  const files = [
    'node_modules', '.dependency-cruiser.cjs', '.dependency-cruiser-tests.mjs',
    'tsconfig.base.json',
  ];
  for (const file of files) {
    await symlink(join(repository, file), join(directory, file));
  }
  await writeFile(
    join(directory, '.dependency-cruiser-known-violations.json'),
    '[]\n',
  );
  await writeFile(join(directory, '.dependency-cruiser-infra-violations.json'), '[]\n');
  await mkdir(join(directory, 'infra'));
  await mkdir(join(directory, 'scripts'), { recursive: true });
  await symlink(
    join(repository, 'scripts/check-dependency-baseline.mjs'),
    join(directory, 'scripts/check-dependency-baseline.mjs'),
  );
  for (const app of applications) {
    const source = join(directory, 'apps', app, 'src');
    await mkdir(source, { recursive: true });
    await writeFile(join(source, 'fixture.ts'), 'export const fixture = true;\n');
    const tests = join(directory, 'apps', app, 'test');
    await mkdir(tests, { recursive: true });
    const ownImport = "import { fixture } from '../src/fixture.ts';\n";
    await writeFile(join(tests, 'fixture.test.ts'), ownImport);
  }
  await mkdir(join(directory, 'libs'), { recursive: true });
  const bridge = join(directory, 'apps/computer/test/support/bridge');
  const bridgeFolder = { recursive: true };
  await mkdir(bridge, bridgeFolder);
  const sourceImport = "import { fixture } from '../../../src/fixture.ts';\n";
  const helper = sourceImport + 'export const channel = { ready: fixture };\n';
  await writeFile(join(bridge, 'channel.ts'), helper);
  const helperImport = "import { channel } from '../../computer/test/support/bridge/channel.ts';\n";
  await writeFile(join(directory, 'apps/server/test/helper.test.ts'), helperImport);
  const specification = join(directory, 'apps/server/src/fixture.spec.ts');
  await writeFile(specification, "import { fixture } from './fixture.ts';\n");
}

/** Allow each test to import its own app and another test helper. */
async function acceptsOwnSource()
{
  const directory = await mkdtemp(join(tmpdir(), 'lint-deps-'));
  try {
    await createRepository(directory);
    const options = { cwd: directory, encoding: 'utf8' as const };
    await execute('npm', ['run', 'lint:deps'], options);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Expect every cross-app source reference to appear in the failed check. */
async function rejectsCrossAppTestImport()
{
  const directory = await mkdtemp(join(tmpdir(), 'lint-deps-'));
  try {
    await createRepository(directory);
    const specification = join(directory, 'apps/server/src/fixture.spec.ts');
    const options = { cwd: directory, encoding: 'utf8' as const };
    for (const app of applications) {
      const otherApp = app === server ? computer : server;
      const forbiddenImport = `import { fixture } from '../../${otherApp}/src/fixture.ts';\n`;
      const testFile = join(directory, 'apps', app, 'test/fixture.test.ts');
      await writeFile(testFile, forbiddenImport);
    }
    const forbiddenSpecification = "import { fixture } from '../../computer/src/fixture.ts';\n";
    await writeFile(specification, forbiddenSpecification);
    await recordFixtureBaseline(directory);
    const result = execute('npm', ['run', 'lint:deps'], options);
    const specificationPath = 'apps/server/src/fixture.spec.ts';
    const specificationFailure = expect(result).rejects;
    await specificationFailure.toHaveProperty('stdout', expect.stringContaining(specificationPath));
    for (const app of applications) {
      const testPath = `apps/${app}/test/fixture.test.ts`;
      const importFailure = expect(result).rejects;
      await importFailure.toHaveProperty('stdout', expect.stringContaining(testPath));
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it('lint:deps accepts app tests that import their own source', acceptsOwnSource);
it('lint:deps refuses a test importing another application source', rejectsCrossAppTestImport);
