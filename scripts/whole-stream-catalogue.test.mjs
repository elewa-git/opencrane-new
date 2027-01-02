/** @file Keep the access and registration reads tied to the original catalogue routes. */
import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';
import { accessExample } from './test/support/permission-handlers.mjs';
import {
  createRepository, removeRepository, repository, runCheck, writeBaseline, writeFile,
} from './test/support/stream-repository.mjs';

beforeEach(createRepository);
afterEach(removeRepository);

const factsExample = {
  route: 'apps/server/src/integrations/facts.ts',
  reader: 'libs/tools/catalogue/access/src/facts.ts',
  entry: './integration-facts',
  previous: `import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember, readToolPolicy } from '@opencrane/models';
import { isToolPolicyAvailable, isToolReviewCurrent, readPublication } from '@opencrane/projections';
import { integrationFactsSchema, type ToolPolicy } from '@opencrane/protocol';
import type { GroupOptions } from '../members/group-routes.ts';
import { loadToolAccess } from './access-reads.ts';`,
  routeImports: `import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { parameters, loadFacts } from '@opencrane/tools-catalogue-access/integration-facts';`,
  readerImports: `import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import { readPublication } from '@opencrane/projections-tools-register/publication';
import { integrationFactsSchema } from '@opencrane/protocol-tools-facts';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { loadToolAccess } from './access-reads.ts';`,
  readerExport: 'export { parameters, loadFacts };',
  operations: `const parameters = z.strictObject({ serverId: recordIdSchema });
const registrationFields = parameters.strip();
const publicationFields = integrationFactsSchema;
type Publication = ToolPolicy;
function registration(store) { return store.readStream('tools', 1, deadline); }
function connected() { return false; }
function savedGrant() { return 1; }
function publication() { return 2; }
function loadFacts(store) { return registration(store); }`,
  handlers: `const emptyQuery = z.strictObject({});
export function readIntegrationFacts(store) { readActiveMember(); return loadFacts(store); }`,
};

/** Commit a route with one read, then test only its recorded transfer to Catalogue. */
function _checkCatalogueSplit(example, change)
{
  const { route, reader, previous, operations, handlers } = example;
  const original = [change.previous ?? previous, operations, handlers];
  writeFile(route, original.join('\n'));
  if (change.existing)
    writeFile(reader, 'export {};');
  writeBaseline({ [route]: change.originalCount ?? 1 });
  const base = commitBase(repository);
  const entry = reader.replace('libs/tools/catalogue/access/', './');
  const manifest = { exports: { [example.entry]: change.entry ?? entry } };
  writeFile('libs/tools/catalogue/access/package.json', JSON.stringify(manifest));
  const server = [change.routeImports ?? example.routeImports, change.handlers ?? handlers];
  const content = [change.readerImports ?? example.readerImports, change.operations ?? operations,
    change.readerExport ?? example.readerExport];
  const target = change.target ?? reader;
  const known = { [target]: change.count ?? 1 };
  if (change.retain)
  {
    server.push("store.readStream('tools', 1, deadline);");
    known[route] = 1;
  }
  writeFile(route, server.join('\n'));
  writeFile(target, content.join('\n'));
  writeBaseline(known);
  return runCheck(base);
}

/** Keep one first-event read and the original admin decision, including added documentation. */
function _allowsCatalogueSplit(example)
{
  const operations = '/** Check the saved registration. */\n' + example.operations;
  const result = _checkCatalogueSplit(example, { operations });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1; rebuild: 0');
}

test.each([accessExample, factsExample])('accepts only the matching catalogue reader $entry',
  _allowsCatalogueSplit);

const catalogueChanges = [
  ['access deadline', accessExample, {
    operations: accessExample.operations.replace('1, deadline', '1, end'),
  }],
  ['facts stream', factsExample, {
    operations: factsExample.operations.replace("'tools'", "'other'"),
  }],
  ['retained access read', accessExample, { retain: true }],
  ['retained facts read', factsExample, { retain: true }],
  ['old count', accessExample, { originalCount: 2 }],
  ['new count', factsExample, {
    count: 2, operations: factsExample.operations + "\nstore.readStream('extra', 1);",
  }],
  ['existing target', factsExample, { existing: true }],
  ['exchanged targets', accessExample, { target: factsExample.reader }],
  ['entry point', factsExample, { entry: './src/index.ts' }],
  ['changed permission', accessExample, {
    handlers: accessExample.handlers.replace('readActiveMember();', ''),
  }],
  ['extra caller', factsExample, {
    handlers: factsExample.handlers + '\nconst extra = 1;',
  }],
  ['original alias', factsExample, {
    previous: factsExample.previous.replace('readToolPolicy', 'other as readToolPolicy'),
  }],
  ['retired integration facts import', factsExample, {
    readerImports: factsExample.readerImports.replace('protocol-tools-facts', 'protocol/integrations'),
  }],
  ['old Protocol path', factsExample, {
    readerImports: factsExample.readerImports.replace('protocol-tools-policy/types', 'protocol'),
  }],
  ['retired publication reader', factsExample, {
    readerImports: factsExample.readerImports.replace('projections-tools-register/publication', 'projections'),
  }],
  ['retired access query', accessExample, {
    routeImports: accessExample.routeImports.replace('protocol-models-access', 'protocol'),
  }],
  ['redirected grant schema', accessExample, {
    readerImports: accessExample.readerImports.replace('protocol-models-access', 'protocol-other'),
  }],
  ['retired grant import', accessExample, {
    readerImports: accessExample.readerImports.replace('@opencrane/events-grants', '@opencrane/events'),
  }],
  ['different group type', accessExample, {
    readerImports: accessExample.readerImports.replace('type { GroupOptions }', '{ GroupOptions }'),
  }],
  ['different source', factsExample, {
    routeImports: factsExample.routeImports.replace(
      '@opencrane/people-access/member-authority',
      '@opencrane/tools/member-authority',
    ),
  }],
  ['extra export', accessExample, {
    readerExport: 'export { parameters, registered, progress, grantRow };',
  }],
  ['reordered fields', factsExample, {
    operations: factsExample.operations.replace(
      'const publicationFields = integrationFactsSchema;\ntype Publication = ToolPolicy;',
      'type Publication = ToolPolicy;\nconst publicationFields = integrationFactsSchema;'),
  }],
];

/** A matching total does not justify changing which operation reads the stream. */
function _rejectsCatalogueChange(_reason, example, change)
{
  const result = _checkCatalogueSplit(example, change);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test.each(catalogueChanges)('rejects catalogue reader drift in %s', _rejectsCatalogueChange);

const inlineSettings = `function loadFacts(store) {
  const installed = registration(store);
  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(acknowledged);
  const response = { serverId, loadedAt: new Date().toISOString(), installed,
    availability: { status: 'unavailable', reason: 'requester_assistant_required',
      policy: current ? 'current' : 'unavailable', sequence: policy.sequence,
      checkedAt: policy.checkedAt } };
  return integrationFactsSchema.parse(response);
}`;
const sharedSettings = `function loadFacts(store) {
  const installed = registration(store);
  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(acknowledged);
  const availability = settingsAvailability(current, policy.sequence);
  const response = { serverId, loadedAt: new Date().toISOString(), installed,
    availability: { ...availability,
      checkedAt: policy.checkedAt } };
  return integrationFactsSchema.parse(response);
}`;
const settingsImport =
  "import { settingsAvailability } from '@opencrane/protocol-tools-register/availability';";
const factsStart = factsExample.operations.slice(0, factsExample.operations.indexOf('function loadFacts'));
const savedSettings = { ...factsExample, operations: factsStart + inlineSettings };
const readerImports = factsExample.readerImports.replace('import { integrationFactsSchema',
  settingsImport + '\nimport { integrationFactsSchema');
const operations = factsStart + sharedSettings;

/** Keep the protected registration read identical while sharing the public reply contract. */
function acceptsSettingsReply()
{
  const result = _checkCatalogueSplit(savedSettings, { operations, readerImports });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1; rebuild: 0');
}

test('accepts the shared settings reply with the original registration read', acceptsSettingsReply);

const alteredReplies = [
  ['wrong package', readerImports.replace('tools-register', 'tools-other'), operations],
  ['renamed binding', readerImports.replace('{ settingsAvailability }',
    '{ other as settingsAvailability }'), operations],
  ['wrong policy', readerImports, operations.replace('current, policy.sequence', 'true, 0')],
  ['other stream', readerImports, operations.replace("'tools'", "'other'")],
  ['other deadline', readerImports, operations.replace('1, deadline', '1, end')],
  ['missing review', readerImports, operations.replace('isToolReviewCurrent(policy)', 'true')],
  ['shadowed helper', readerImports, operations.replace('const installed',
    'const settingsAvailability = other; const installed')],
];

/** Reject changes to the read and the policy checks even when the helper is present. */
function rejectsSettingsDrift(reason, imports, source)
{
  const change = { readerImports: imports, operations: source };
  _rejectsCatalogueChange(reason, savedSettings, change);
}

test.each(alteredReplies)('rejects a shared settings reply with %s', rejectsSettingsDrift);
