/** @file Check that a shared command schema preserves the exact reads of the original handler. */
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { removalTransfer, welcomeTransfer } from './test/support/command-handlers.mjs';
import { commitBase } from './test/support/git-repository.mjs';
import {
  createRepository, destination, original, removeRepository, repository,
  runCheck, writeBaseline, writeFile,
} from './test/support/stream-repository.mjs';

beforeEach(createRepository);
afterEach(removeRepository);

/** Track each read in Git so a moved command cannot account for another reader. */
function transferCommand(contract, edit = {})
{
  const zod = "import { z } from 'zod';";
  const reads = original.repeat(contract.count);
  const source = [zod, contract.previousImport, contract.schema, reads];
  writeFile(contract.previous, source.join('\n'));
  writeBaseline({ [contract.previous]: contract.count });
  const base = commitBase(repository);
  if (!edit.keepPrevious)
    rmSync(join(repository, contract.previous));
  const target = edit.target ?? contract.reader;
  const next = [zod, edit.commandImport ?? contract.commandImport, edit.reads ?? reads];
  writeFile(target, next.join('\n'));
  const moved = [edit.ids ?? contract.ids, zod, edit.schema ?? contract.schema,
    edit.publish ?? contract.publish];
  if (edit.append)
    moved.push(edit.append);
  const path = contract === welcomeTransfer ? './commands' : '.';
  const manifest = {
    name: edit.packageName ?? contract.packageName,
    exports: { [path]: edit.entry ?? './src/' + contract.file },
  };
  writeFile(join(dirname(contract.folder), 'package.json'), JSON.stringify(manifest));
  writeFile(join(contract.folder, contract.file), moved.join('\n'));
  if (edit.barrel)
    writeFile(join(contract.folder, 'index.ts'), edit.barrel);
  writeBaseline({ [target]: contract.count });
  return runCheck(base);
}

/** Only the two reviewed handlers may import their unchanged command schemas. */
function acceptsCommandTransfer(contract)
{
  const result = transferCommand(contract);
  expect(result.status, result.stderr).toBe(0);
}

test.each([welcomeTransfer, removalTransfer])('shares the command schema for $reader',
  acceptsCommandTransfer);

/** Keep the reviewed declarations identical when the public checks gain descriptions. */
function acceptsWelcomeDescriptions()
{
  const schema = welcomeTransfer.schema.replaceAll('\nconst ', '\n/** Check a field. */\nconst ');
  const result = transferCommand(welcomeTransfer, { schema });
  expect(result.status, result.stderr).toBe(0);
}

test('shares the command schema with descriptions on Welcome declarations',
  acceptsWelcomeDescriptions);

const changedCommands = [
  ['the former onboarding barrel', {
    commandImport: welcomeTransfer.commandImport.replace('agents-welcome/commands', 'agents-onboarding'),
  }],
  ['the old nested barrel in place of direct commands', {
    entry: './src/index.ts', barrel: welcomeTransfer.barrel,
  }],
  ['an ordinary block comment', {
    schema: welcomeTransfer.schema.replace('const start', '/* Start. */\nconst start'),
  }],
  ['a line comment', {
    schema: welcomeTransfer.schema.replace('const start', '// Start.\nconst start'),
  }],
  ['a second description', {
    schema: welcomeTransfer.schema.replace('const start', '/** One. */\n/** Two. */\nconst start'),
  }],
  ['a call after a description', {
    schema: welcomeTransfer.schema.replace('const start', '/** Start. */\nsend();\nconst start'),
  }],
  ['a change inside a declaration', {
    schema: welcomeTransfer.schema.replace('z.union', '/** Changed. */ z.union'),
  }],
  ['an unrelated manifest', { packageName: '@opencrane/protocol-agents-onboarding' }],
  ['the old member refusal export', {
    commandImport: welcomeTransfer.commandImport.replace('people/member-refusal', 'people'),
  }],
  ['changed read', { reads: "history(store, 'other');\n" }],
  ['another path', { target: destination }],
  ['original reader left in place', { keepPrevious: true }],
  ['a different validator', { schema: welcomeTransfer.schema.replace('union', 'intersection') }],
  ['a declaration inside a comment', { schema: '/*' + welcomeTransfer.schema + '*/' }],
  ['a different ID', { ids: welcomeTransfer.ids.replace('chatIdSchema', 'recordIdSchema') }],
  ['the former conversation barrel', {
    ids: "import { chatIdSchema as idSchema } from '@opencrane/events';",
  }],
  ['an unrelated conversation module', {
    ids:
      "import { chatIdSchema as idSchema } from '@opencrane/events-conversations-membership/groups';",
  }],
  ['a type-only export', { publish: welcomeTransfer.publish.replace('export', 'export type') }],
  ['a missing export', { publish: '' }],
  ['a redirected package', { entry: './src/other.ts' }],
  ['invalid syntax', { append: 'const = ;' }],
  ['a side effect', { append: 'send();' }],
  ['a different package', {
    commandImport: welcomeTransfer.commandImport.replace('protocol-agents-welcome', 'other'),
  }],
];

/** Keep the read expression and both ends of the import chain intact. */
function refusesCommandTransfer(_case, edit)
{
  const result = transferCommand(welcomeTransfer, edit);
  expect(result.status, result.stdout).toBe(1);
}

test.each(changedCommands)('refuses a command schema transfer with %s', refusesCommandTransfer);

const changedRemovalCommands = [
  ['the old Protocol import', {
    commandImport: removalTransfer.commandImport.replace('protocol-people-removal', 'protocol'),
  }],
  ['a barrel in place of the removal command', {
    entry: './src/index.ts', barrel: removalTransfer.barrel,
  }],
  ['the old package name', { packageName: '@opencrane/protocol' }],
  ['a redirected package entry', { entry: './src/other.ts' }],
  ['a type-only export', { publish: removalTransfer.publish.replace('export', 'export type') }],
  ['a missing export', { publish: '' }],
  ['an extra statement', { append: 'send();' }],
  ['a redirected ID check', { ids: removalTransfer.ids.replace('events-fields/ids', 'other') }],
  ['the former ID path', { ids: removalTransfer.ids.replace('events-fields', 'events') }],
  ['a replaced read', { reads: original.repeat(3) + "history(store, 'other');\n" }],
  ['the original reader left in place', { keepPrevious: true }],
  ['a changed validator', { schema: removalTransfer.schema.replace('.strict()', '') }],
  ['a different package', {
    commandImport: removalTransfer.commandImport.replace('protocol', 'other'),
  }],
  ['invalid syntax beside the removal command', { append: 'const = ;' }],
];

/** Match all four member reads even when the total stays the same. */
function refusesRemovalTransfer(_case, edit)
{
  const result = transferCommand(removalTransfer, edit);
  expect(result.status, result.stdout).toBe(1);
}

test.each(changedRemovalCommands)('refuses a removal command schema transfer with %s',
  refusesRemovalTransfer);
