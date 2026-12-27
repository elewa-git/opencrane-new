/** @file Describe the Server route and assistant history checks used in the read guard tests. */
/** Keep the HTTP handler in the Server route that originally read both streams. */
export const assistantRoute = 'apps/server/src/assistants/routes.ts';
/** Transfer both reads to this module in the shared assistant library. */
export const assistantReads = 'libs/agents/shared/src/assistant-reads.ts';
const routeImports = "import { change, visibleAssistant } from '@opencrane/agents-shared/reads';";
const groupImport =
  "import { PayingGroupRefused, groupMembership } from '@opencrane/people-access/paying-group';";
const groupCheck =
  'await groupMembership(options.store, options.silo, memberId, groupId, options.binding);';
const groupOptions = '{ binding: options.binding }';
const groupedCheck =
  `await groupMembership(options.store, options.silo, memberId, groupId,
          ${groupOptions});`;
const readImports = "import { history } from '@opencrane/event-store';";
/** Identify the original local settings type before it moved to People. */
export const formerOptions = "import type { ChatOptions } from '../chat/routes.ts';";
const routeOptions = "import type { ChatOptions } from '../chat/options.ts';";
const readerOptions =
  "import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';";
/** Keep the calls made by the route after the reader moves. */
export const assistantHandler = 'function readAssistants() { return [visibleAssistant(), change()]; }';
/** Move the turn lookup beside the operations that read it. */
export const turnDetails = 'const turnDetails = true;';
/** Preserve the original sequence of assistant and computer checks. */
export const operations = [
  `async function visibleAssistant() { ${groupCheck} return assistantRow(); }`,
  "function assistantRow() { return history(store, 'computer'); }",
  "function change() { return history(store, 'assistant'); }",
  'function isBusy() { return turnDetails; }',
];
const readExports = 'export { change, visibleAssistant };';
/** Use a single reader for both histories, with only the two required exports. */
export const movedReads = [
  readerOptions, readImports, groupImport, turnDetails,
  operations[0].replace(groupCheck, groupedCheck), ...operations.slice(1), readExports,
].join('\n');
/** Allow Server to call the extracted operations from the original handler. */
export const movedHandler = [routeOptions, routeImports, assistantHandler].join('\n');

/** Reject a changed binding, declaration, read expression, count or destination. */
export const incompleteSplits = [
  [movedReads.replace('people-access/paying-group', 'people/wrong-owner')],
  [movedReads.replace('PayingGroupRefused, groupMembership', 'PayingGroupRefused, other as groupMembership')],
  [movedReads.replace(groupOptions, '{ binding: other.binding }')],
  [movedReads.replace(groupOptions, '{ binding: options.binding, deadline: Infinity }')],
  [movedReads.replace(groupOptions, '{ ...options }')],
  [movedReads.replace('memberId, groupId,', 'groupId, memberId,')],
  [movedReads.replace(groupedCheck, groupedCheck + ' ' + groupedCheck)],
  [movedReads.replace(groupedCheck, 'const groupMembership = allow; ' + groupedCheck)],
  [movedReads.replace(groupedCheck, '').replace('return assistantRow();', 'return true;')],
  [movedReads.replace(groupedCheck, '/* ' + groupedCheck + ' */')],
  [movedReads.replace(groupedCheck, '') + '\n' + groupedCheck],
  [movedReads.replace('return assistantRow();', "return history(store, 'extra');")],
  [movedReads.replace(readerOptions, '')],
  [movedReads.replace(readerOptions, formerOptions)],
  [movedReads.replace('people-groups/options', 'people/other')],
  [movedReads.replace('people-groups/options', 'conversations')],
  [movedReads.replace('ParticipationOptions', 'GroupOptions')],
  [movedReads.replace('as ChatOptions', 'as OtherOptions')],
  [movedReads.replace('import type', 'import')],
  [readerOptions + '\n' + movedReads],
  [formerOptions + '\n' + movedReads],
  ['// ' + readerOptions + '\n' + movedReads.replace(readerOptions, formerOptions)],
  [readImports + '\n' + movedReads],
  [movedReads, assistantHandler],
  [movedReads, movedHandler.replace('/reads', '/other')],
  [movedReads, movedHandler, assistantReads, true],
  [movedReads.replace("'computer'", "'member'")],
  [movedReads.replace('return assistantRow();', 'return true;')],
  [movedReads.replace('return turnDetails;', 'return false;')],
  [movedReads.replace('function change', 'function other')],
  [movedReads.replace('import { history }', 'import { other as history }')],
  [movedReads.replace('export { change, visibleAssistant };', '')],
  [movedReads, movedHandler.replace('return [', 'return false && [')],
  [movedReads, movedHandler + '\n' + operations[0]],
  [movedReads, movedHandler, 'libs/agents/shared/src/copy.ts'],
];
