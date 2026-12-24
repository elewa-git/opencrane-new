/** @file Describe the Server route and assistant history checks used in the read guard tests. */
/** Keep the HTTP handler in the Server route that originally read both streams. */
export const assistantRoute = 'apps/server/src/assistants/routes.ts';
/** Transfer both reads to this module in the shared assistant library. */
export const assistantReads = 'libs/agents/shared/src/assistant-reads.ts';
const routeImports = "import { change, visibleAssistant } from '@opencrane/agents-shared/reads';";
const readImports = "import { history } from '@opencrane/event-store';";
/** Identify the original local settings type before it moved to People. */
export const formerOptions = "import type { ChatOptions } from '../chat/routes.ts';";
const routeOptions = "import type { ChatOptions } from '../chat/options.ts';";
const readerOptions =
  "import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';";
/** Keep the calls made by the route after the reader moves. */
export const assistantHandler = 'function readAssistants() { return [visibleAssistant(), change()]; }';
/** Move the turn lookup beside the operations that read it. */
export const turnDetails = 'const turnDetails = true;';
/** Preserve the original sequence of assistant and computer checks. */
export const operations = [
  'function visibleAssistant() { return assistantRow(); }',
  "function assistantRow() { return history(store, 'computer'); }",
  "function change() { return history(store, 'assistant'); }",
  'function isBusy() { return turnDetails; }',
];
const readExports = 'export { change, visibleAssistant };';
/** Use a single reader for both histories, with only the two required exports. */
export const movedReads = [readerOptions, readImports, turnDetails, ...operations, readExports].join('\n');
/** Allow Server to call the extracted operations from the original handler. */
export const movedHandler = [routeOptions, routeImports, assistantHandler].join('\n');

/** Reject a changed binding, declaration, read expression, count or destination. */
export const incompleteSplits = [
  [movedReads.replace(readerOptions, '')],
  [movedReads.replace(readerOptions, formerOptions)],
  [movedReads.replace('/group-options', '/other')],
  [movedReads.replace('people/group-options', 'conversations')],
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
