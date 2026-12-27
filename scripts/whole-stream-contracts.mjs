/** @file Compare the original readers with their extracted request and permission checks. */
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { sameImplementation } from './ci/module-moves.mjs';
import { sameDeclarations } from './whole-stream-moves.mjs';

// Retire these two comparisons when both handlers are in the base revision.
const welcome = {
  previous: 'apps/server/src/onboarding/welcome.ts',
  reader: 'libs/agents/personal/onboarding/welcome/src/welcome.ts',
  count: 1,
  names: ['common', 'start', 'answer', 'inputSchema'],
  original: "import { idSchema, MemberRefusal } from '../members/guard.ts';",
  replacement: [
    "import { MemberRefusal } from '@opencrane/people/member-refusal';",
    `import { welcomeCommandSchema as inputSchema, type welcomeStartSchema as start,
  type welcomeAnswerSchema as answer } from '@opencrane/protocol-agents-welcome/commands';`,
  ],
  folder: 'libs/protocol/agents/welcome/src',
  packageName: '@opencrane/protocol-agents-welcome',
  file: 'welcome-commands.ts',
  ids: ["import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';"],
  publish: `export { start as welcomeStartSchema, answer as welcomeAnswerSchema,
  inputSchema as welcomeCommandSchema };`,
};
const removal = {
  previous: 'apps/server/src/members/removal.ts',
  reader: 'libs/people/main/src/membership/removal.ts',
  count: 4,
  names: ['removalBody'],
  original: "import { recordIdSchema } from '@opencrane/events';",
  replacement: [
    "import { memberRemovalCommandSchema as removalBody } from '@opencrane/protocol-people-removal';",
  ],
  folder: 'libs/protocol/people/removal/src',
  packageName: '@opencrane/protocol-people-removal',
  file: 'member-removal.ts',
  ids: ["import { recordIdSchema } from '@opencrane/events-fields/ids';"],
  publish: 'export { removalBody as memberRemovalCommandSchema };',
};

/** Require real top-level statements. A comment or string must never stand in for code. */
function statementWithText(source, text)
{
  for (const statement of source.statements) {
    if (statement.getText(source) === text)
      return statement;
  }
}

/** Only a single JSDoc may separate the moved Welcome declarations. */
function consecutiveDeclarations(source, matches, allowDescriptions)
{
  for (let index = 1; index < matches.length; index++)
  {
    const current = matches[index];
    const gap = source.text.slice(matches[index - 1].end, current.getStart(source));
    if (gap === '\n')
      continue;
    if (!allowDescriptions || current.jsDoc?.length !== 1)
      return false;
    const description = current.jsDoc[0];
    if (!ts.isJSDoc(description) || gap !== '\n' + description.getText(source) + '\n')
      return false;
  }
  return true;
}

/** Match a single, consecutive group of const declarations in the reviewed order. */
function commandBlock(source, names, allowDescriptions = false)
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
  if (matches.length !== names.length || !consecutiveDeclarations(source, matches, allowDescriptions))
    return;
  const start = matches[0].getStart(source);
  const end = matches.at(-1).end;
  const lines = [];
  for (const statement of matches)
    lines.push(statement.getText(source));
  return { start, end, text: lines.join('\n') };
}

/**
 * Require the caller's public import to resolve directly to the checked module.
 * A barrel could substitute a different validator for the reviewed command.
 */
function publishesContract(contract)
{
  const file = contract.folder + '/../package.json';
  if (!existsSync(file))
    return false;
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  if (manifest.name !== contract.packageName)
    return false;
  const path = contract === welcome ? './commands' : '.';
  return manifest.exports?.[path] === './src/' + contract.file;
}

/** Compare the original schemas byte for byte and check their dependencies in Protocol. */
function sameContract(program, contract, block)
{
  const source = program.getSourceFile(contract.folder + '/' + contract.file);
  if (!source || source.parseDiagnostics.length || !publishesContract(contract))
    return false;
  // Each file has the reviewed declarations, two imports and one export.
  if (source.statements.length !== contract.names.length + 3)
    return false;
  const required = [...contract.ids, contract.publish, "import { z } from 'zod';"];
  for (const statement of required)
  {
    if (!statementWithText(source, statement))
      return false;
  }
  return commandBlock(source, contract.names, contract === welcome)?.text === block.text;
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

// Remove these comparisons when the split sources and their counts are in the base revision.
const assistantReads = new Set(['turnDetails', 'visibleAssistant', 'assistantRow', 'change', 'isBusy']);
const readImport = "import { change, visibleAssistant } from '@opencrane/agents-shared/reads';";
const readExport = 'export { change, visibleAssistant };';

const readerSettings =
  "import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';";
const originalSettings = "import type { ChatOptions } from '@opencrane/conversations';";

const groupImport =
  "import { PayingGroupRefused, groupMembership } from '@opencrane/people-access/paying-group';";
const originalGroupCall =
  'groupMembership(options.store, options.silo, memberId, groupId, options.binding)';
const currentGroupCall = `groupMembership(options.store, options.silo, memberId, groupId,
          { binding: options.binding })`;

/** Compare the original permission check after People grouped the binding with optional settings. */
function originalAssistantCheck(source)
{
  if (!statementWithText(source, groupImport))
    return;

  const checks = [];
  /** Count only calls within the declaration that decides whether this assistant is visible. */
  function visit(node)
  {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'groupMembership')
      checks.push(node);
    ts.forEachChild(node, visit);
  }
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'visibleAssistant')
      visit(statement);
  }
  if (checks.length !== 1)
    return;
  const check = checks[0];
  if (!ts.isAwaitExpression(check.parent) || check.getText(source) !== currentGroupCall)
    return;

  const before = source.text.slice(0, check.getStart(source));
  const after = source.text.slice(check.end);
  return before + originalGroupCall + after;
}

/** Restore the original binding for comparison only after verifying its exact type and owner. */
function assistantReaderSource(operations)
{
  const source = ts.createSourceFile('assistant-reads.ts', operations, ts.ScriptTarget.Latest);
  for (const statement of source.statements)
  {
    if (!ts.isImportDeclaration(statement) || statement.getText(source) !== readerSettings)
      continue;

    const before = operations.slice(0, statement.getStart(source));
    const after = operations.slice(statement.getEnd());
    return before + originalSettings + after;
  }
}

/** Accept only the reviewed handover of both reads, keeping each declaration in one place. */
export function sameAssistantReads(before, handler, operations)
{
  const settings = assistantReaderSource(operations);
  if (!settings)
    return false;
  const source = ts.createSourceFile('assistant-reads.ts', settings, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length)
    return false;
  const content = originalAssistantCheck(source);
  if (!content)
    return false;

  const readers = { content, wiring: [readExport], names: assistantReads };
  const routes = { content: handler, wiring: [readImport] };
  return sameDeclarations(before, [readers, routes]);
}
