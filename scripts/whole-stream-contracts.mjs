import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { sameImplementation } from './ci/module-moves.mjs';

// Retire these two comparisons when both handlers are in the base revision.
const welcome = {
  previous: 'apps/server/src/onboarding/welcome.ts',
  reader: 'libs/agents/personal/onboarding/src/welcome/welcome.ts',
  count: 1,
  names: ['common', 'start', 'answer', 'inputSchema'],
  original: "import { idSchema, MemberRefusal } from '../members/guard.ts';",
  replacement: [
    "import { MemberRefusal } from '@opencrane/people/member-refusal';",
    `import { welcomeCommandSchema as inputSchema, type welcomeStartSchema as start,
  type welcomeAnswerSchema as answer } from '@opencrane/protocol-agents-onboarding';`,
  ],
  folder: 'libs/protocol/agents/onboarding/src',
  packageName: '@opencrane/protocol-agents-onboarding',
  file: 'welcome-commands.ts',
  ids: ["import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';"],
  publish: `export { start as welcomeStartSchema, answer as welcomeAnswerSchema,
  inputSchema as welcomeCommandSchema };`,
  exports: ['welcomeStartSchema', 'welcomeAnswerSchema', 'welcomeCommandSchema'],
};
const removal = {
  previous: 'apps/server/src/members/removal.ts',
  reader: 'libs/people/main/src/membership/removal.ts',
  count: 4,
  names: ['removalBody'],
  original: "import { recordIdSchema } from '@opencrane/events';",
  replacement: [
    "import { memberRemovalCommandSchema as removalBody } from '@opencrane/protocol';",
  ],
  folder: 'libs/protocol/main/src',
  packageName: '@opencrane/protocol',
  file: 'members.ts',
  ids: [
    "import { welcomeStartedDataSchema } from '@opencrane/events';",
    "import { recordIdSchema } from '@opencrane/events-fields/ids';",
  ],
  publish: 'export { removalBody as memberRemovalCommandSchema };',
  exports: ['memberRemovalCommandSchema'],
};

/** Require real top-level statements. A comment or string must never stand in for code. */
function statementWithText(source, text)
{
  for (const statement of source.statements) {
    if (statement.getText(source) === text)
      return statement;
  }
}

/** Match a single, consecutive group of const declarations in the reviewed order. */
function commandBlock(source, names)
{
  const matches = [];
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement))
      continue;
    const list = statement.declarationList;
    const name = list.declarations[0]?.name;
    if (!name || !ts.isIdentifier(name) || !names.includes(name.text))
      continue;
    if (list.declarations.length !== 1 || !(list.flags & ts.NodeFlags.Const))
      return;
    if (name.text !== names[matches.length])
      return;
    matches.push(statement);
  }
  if (matches.length !== names.length)
    return;
  const start = matches[0].getStart(source);
  const end = matches.at(-1).end;
  const text = source.text.slice(start, end);
  const lines = [];
  for (const statement of matches)
    lines.push(statement.getText(source));
  if (text === lines.join('\n'))
    return { start, end, text };
}

/** Follow each runtime export to the module containing the copied declarations. */
function publishesCommands(index, contract)
{
  const required = new Set(contract.exports);
  for (const statement of index.statements) {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly)
      continue;
    if (statement.moduleSpecifier?.text !== './' + contract.file)
      continue;
    const names = statement.exportClause;
    if (!names || !ts.isNamedExports(names))
      continue;
    for (const entry of names.elements) {
      if (!entry.isTypeOnly && !entry.propertyName)
        required.delete(entry.name.text);
    }
  }
  return required.size === 0;
}

/** Require the import to use the public entry point checked below. */
function usesPublicIndex(contract)
{
  const file = contract.folder + '/../package.json';
  if (!existsSync(file))
    return false;
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  return manifest.name === contract.packageName && manifest.exports?.['.'] === './src/index.ts';
}

/** Compare the original schemas byte for byte and check their dependencies in Protocol. */
function sameContract(program, contract, block)
{
  const source = program.getSourceFile(contract.folder + '/' + contract.file);
  const index = program.getSourceFile(contract.folder + '/index.ts');
  if (!source || !index || source.parseDiagnostics.length || index.parseDiagnostics.length)
    return false;
  if (!usesPublicIndex(contract) || !publishesCommands(index, contract))
    return false;
  // Only Welcome has a dedicated file. Members also contains the existing reply schemas.
  if (contract === welcome && source.statements.length !== welcome.names.length + 3)
    return false;
  const required = [...contract.ids, contract.publish, "import { z } from 'zod';"];
  for (const statement of required)
  {
    if (!statementWithText(source, statement))
      return false;
  }
  return commandBlock(source, contract.names)?.text === block.text;
}

/** Rebuild the expected handler using only the reviewed import and validator relocation. */
export function movedCommandSchema(previous, old, file, program)
{
  const contract = previous === welcome.previous ? welcome : removal;
  if (previous !== contract.previous || file !== contract.reader || old.count !== contract.count)
    return false;
  const source = ts.createSourceFile(previous, old.content, ts.ScriptTarget.Latest);
  const imported = statementWithText(source, contract.original);
  const block = commandBlock(source, contract.names);
  if (!imported || !block || imported.end >= block.start || !sameContract(program, contract, block))
    return false;
  const reader = program.getSourceFile(file);
  if (!reader || reader.parseDiagnostics.length || old.content[block.end] !== '\n')
    return false;
  for (const replacement of contract.replacement) {
    if (!statementWithText(reader, replacement))
      return false;
  }
  const expected = old.content.slice(0, imported.getStart(source)) + contract.replacement.join('\n') +
    old.content.slice(imported.end, block.start) + old.content.slice(block.end + 1);
  return sameImplementation(expected, reader.text);
}
