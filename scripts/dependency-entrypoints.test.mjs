import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import applicationTests from '../.dependency-cruiser-tests.mjs';

const require = createRequire(import.meta.url);
const configuration = require('../.dependency-cruiser.cjs');

function isNativeRule(rule)
{
  return rule.name === 'runner-protection-imports-resolve';
}

function checksNativeHelper()
{
  const rule = configuration.forbidden.find(isNativeRule);
  const loader = new RegExp(rule.from.path);
  const compiledFile = new RegExp(rule.to.pathNot);
  const source = 'libs/isolation/protection/src/';
  expect(loader.test(source + 'runner-protection.ts')).toBe(true);
  expect(loader.test(source + 'service-protection.ts')).toBe(false);
  expect(loader.test('libs/isolation/main/src/protection/runner-protection.ts')).toBe(false);
  expect(compiledFile.test('./runner-protection.node')).toBe(true);
  expect(compiledFile.test('./missing.node')).toBe(false);
}

it('allows only the built native helper in the process protection loader', checksNativeHelper);

const eventsSource = existsSync('libs/events/main/src') ? 'libs/events/main/src/' : 'libs/events/src/';

function checksEventEntrypoints(rule) {
  return rule.name === 'public-entry-only-libs-events';
}

/** Keep the parser public and the remaining Bridge and registry details private. */
function checkEventVisibility(publicEntrypoints)
{
  const privateBridge = publicEntrypoints.test(eventsSource + 'bridge-events.ts');
  const restricted = expect(privateBridge);
  restricted.toBe(false);
  const definitions = publicEntrypoints.test(eventsSource + 'data.ts');
  const privateDefinitions = expect(definitions);
  privateDefinitions.toBe(false);
  const parser = publicEntrypoints.test(eventsSource + 'parse.ts');
  const published = expect(parser);
  published.toBe(true);
}

/** Locate the checks that require a saved tool definition and the Node digest reader. */
function revisionEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-revisions';
}

/** Keep the Node revision checks separate from catalogue fields displayed in the browser. */
function checksRevisionOwner()
{
  const rule = configuration.forbidden.find(revisionEntrypoints);
  checkFieldOwner(rule, 'libs/events/tools/revisions/src/', ['mcp-catalogue.ts']);
}
it('publishes the tool revision checks under their own package', checksRevisionOwner);

/** Find the package that owns file delivery frames and conversation file events. */
function fileEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-files';
}

/** Keep the Computer’s transfer messages separate from the checks used to replay events. */
function checksFileOwner()
{
  const rule = configuration.forbidden.find(fileEntrypoints);
  const modules = ['file-delivery.ts', 'file-events.ts', 'file-changes.ts', 'file-event-type.ts'];
  checkFieldOwner(rule, 'libs/events/files/src/', modules);
}
it('publishes file events and transfer messages through their own package', checksFileOwner);

/** Find the Node-only digest package shared by the Computer and Server. */
function digestEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-digest';
}

/** Find the reader that preserves each number in a tool request. */
function jsonEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-json';
}

/** Keep the browser contracts and the event registry out of both Node entry points. */
function checksDigestOwners()
{
  const digest = configuration.forbidden.find(digestEntrypoints);
  checkFieldOwner(digest, 'libs/events/digest/src/', ['digest.ts', 'digest.types.ts']);
  const reader = configuration.forbidden.find(jsonEntrypoints);
  const names = ['lossless-json.ts', 'lossless-json.types.ts'];
  checkFieldOwner(reader, 'libs/events/json/src/', names);
}
it('publishes byte digests and lossless JSON from distinct owners', checksDigestOwners);

/** Find the shared definitions for selecting a conversation list. */
function listEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-protocol-conversations-list';
}

/** Let Web import the section names without loading the Server query validator. */
function listChoices()
{
  const rule = configuration.forbidden.find(listEntrypoints);
  const folder = 'libs/protocol/conversations/list/src/';
  const choices = ['conversation-section.types.ts', 'conversation-list-query.ts'];
  checkFieldOwner(rule, folder, choices);
}
it('publishes the section names independently of conversation list validation', listChoices);

/** Find the browser's view of the saved conversation changes. */
function transcriptEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-protocol-conversations-transcript';
}

/** Web needs only the conversation receipt names, with no direct dependency on Events. */
function transcriptRecords()
{
  const rule = configuration.forbidden.find(transcriptEntrypoints);
  const folder = 'libs/protocol/conversations/transcript/src/';
  checkFieldOwner(rule, folder, ['conversation-event.ts']);
}
it('publishes conversation receipts through the browser protocol', transcriptRecords);

/** Find the common conversation checks used for both commands and saved events. */
function conversationEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-main';
}

/** Keep event names and subject checks available without loading the event registry. */
function conversationRecords()
{
  const rule = configuration.forbidden.find(conversationEntrypoints);
  const modules = ['conversation.ts', 'chat-event-type.ts', 'ids.ts', 'modes.ts'];
  checkFieldOwner(rule, 'libs/events/conversations/main/src/', modules);
  const publicFields = new RegExp(rule.to.pathNot);
  const previous = expect(publicFields.test('libs/events/conversations/main/src/preferences.ts'));
  previous.toBe(false);
}
it('publishes the conversation record checks from their owner', conversationRecords);

/** Find the package that checks the audience at the start of a conversation. */
function membershipEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-membership';
}

/** Keep the checks for starting a conversation separate from the work on a Computer. */
function membershipRecords()
{
  const rule = configuration.forbidden.find(membershipEntrypoints);
  const modules = ['membership.ts', 'children.ts', 'groups.ts', 'preferences.ts'];
  checkFieldOwner(rule, 'libs/events/conversations/membership/src/', modules);
}
it('publishes conversation membership at its own boundary', membershipRecords);

/** Locate the turn checks shared by Computer admission, replay and model requests. */
function computerTurnEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-computers-turns';
}

/** Check both ends of a Computer turn without loading the registry or the desktop controller. */
function computerTurns()
{
  const rule = configuration.forbidden.find(computerTurnEntrypoints);
  checkFieldOwner(rule, 'libs/events/computers/turns/src/', ['turns.ts']);
}
it('publishes Computer turn records independently of desktop control', computerTurns);

/** Find the boundary that applies when Server reads a Computer report. */
function checksReportEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-reports';
}

/** Only the owning package can publish these fields for use outside the registry. */
function checkFieldOwner(rule, folder, names)
{
  expect(rule?.severity).toBe('error');
  const published = new RegExp(rule.to.pathNot);
  const main = configuration.forbidden.find(checksEventEntrypoints);
  expect(main?.severity).toBe('error');
  const registry = new RegExp(main.to.pathNot);
  for (const name of names)
  {
    expect(published.test(folder + name)).toBe(true);
    expect(published.test(folder + 'internal/' + name)).toBe(false);
    expect(registry.test(eventsSource + name)).toBe(false);
  }
  checkEventVisibility(registry);
}

/** Keep public reasons and labels separate from the private event definitions. */
function checksPublicReportFields()
{
  const rule = configuration.forbidden.find(checksReportEntrypoints);
  const names = ['bridge-failure-reason.ts', 'command-activity-label.ts', 'report.types.ts'];
  checkFieldOwner(rule, 'libs/events/conversations/reports/src/', names);
}

it('publishes failure reasons and command labels only with Computer reports',
  checksPublicReportFields);

/** Identify the package used to replay Computer activity in a conversation. */
function checksActivityEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-activity';
}

/** Keep the list of report names independent of event builders and validators. */
function checksActivityOwner()
{
  const activity = configuration.forbidden.find(checksActivityEntrypoints);
  const names = ['private-reports.ts', 'command-activity.ts', 'native-request.ts', 'tool-activity.ts'];
  checkFieldOwner(activity, 'libs/events/conversations/activity/src/', names);
  const reports = configuration.forbidden.find(checksReportEntrypoints);
  const visible = new RegExp(reports.to.pathNot);
  expect(visible.test('libs/events/conversations/reports/src/private-reports.ts')).toBe(false);
}

it('publishes private replies, commands and refusals through conversation activity', checksActivityOwner);

/** Locate the checks on a hosted image that the scanner and the registry share. */
function imageEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-images';
}

/** Require callers to import a claim or receipt from the image contract itself. */
function hostedImageRecords()
{
  const rule = configuration.forbidden.find(imageEntrypoints);
  checkFieldOwner(rule, 'libs/events/tools/images/src/', ['hosted-image.ts']);
}

it('publishes hosted image claims and receipts from their own package', hostedImageRecords);

/** Locate the checks for a member's request and the administrator's response. */
function requestEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-requests';
}

/** Locate the saved checks for one run of a tool server. */
function instanceEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-instances';
}

/** Prevent the registry from exporting either of these contracts on behalf of Tools. */
function toolServiceRecords()
{
  const requests = configuration.forbidden.find(requestEntrypoints);
  const instances = configuration.forbidden.find(instanceEntrypoints);
  checkFieldOwner(requests, 'libs/events/tools/requests/src/', ['addon-requests.ts']);
  checkFieldOwner(instances, 'libs/events/tools/instances/src/', ['mcp-instance.ts']);
}

it('publishes add-on requests and server runs from their own packages', toolServiceRecords);

/** Find the checks shared by the Computer, the Agent Gateway and event readers. */
function checksCallEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-calls';
}

/** Keep the Computer's text check independent of the heavier dispatch contracts. */
function checksCallOwner()
{
  const calls = configuration.forbidden.find(checksCallEntrypoints);
  const names = ['tool-call.ts', 'tool-dispatch.ts'];
  checkFieldOwner(calls, 'libs/events/tools/calls/src/', names);
}

it('publishes tool identifiers and dispatch records from Tool calls', checksCallOwner);

/** Find the public check for a request that a person must review. */
function approvalRequestEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-tools-approval-requests';
}

/** Keep the optional routine details private to the check for the request as a whole. */
function approvalRequests()
{
  const request = configuration.forbidden.find(approvalRequestEntrypoints);
  const folder = 'libs/events/tools/approval-requests/src/';
  checkFieldOwner(request, folder, ['approval-request.ts']);
  const visible = new RegExp(request.to.pathNot);
  expect(visible.test(folder + 'routine-approval.ts')).toBe(false);
}

it('publishes only the complete request for tool approval', approvalRequests);

/** Identify the event package that owns permission outcomes. */
function checksDecisionEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-decisions';
}

/** Keep the permission result distinct from proof that a tool received the call. */
function checksDecisionOwner()
{
  const decisions = configuration.forbidden.find(checksDecisionEntrypoints);
  const names = ['decision-recorded.ts', 'decision-events.ts'];
  checkFieldOwner(decisions, 'libs/events/decisions/src/', names);
}

it('publishes permission results with decision event names', checksDecisionOwner);

/** Find the checks for work requested from a parent conversation. */
function checksChildEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-children';
}

/** Replaying child work must use the same definitions as the commands that started it. */
function checksChildOwner()
{
  const children = configuration.forbidden.find(checksChildEntrypoints);
  const names = [
    'child-activation.ts', 'child-publication.ts', 'child-request.ts', 'child-request.types.ts',
  ];
  checkFieldOwner(children, 'libs/events/conversations/children/src/', names);
}

it('publishes child requests, activation and updates from one owner', checksChildOwner);

/** Find the event definitions that bind a reservation to its provider. */
function checksBudgetEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-budgets-records';
}

/** The writer and registry should check the same reservation and dispatch fields. */
function checksBudgetOwner()
{
  const records = configuration.forbidden.find(checksBudgetEntrypoints);
  const names = ['budget-events.ts', 'budget-reservations.ts'];
  checkFieldOwner(records, 'libs/events/budgets/records/src/', names);
}

it('publishes reservations and budget registration together', checksBudgetOwner);

/** Find the package shared by turn admission and the budget writer. */
function checksProviderEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-models-providers';
}

/** Require a direct import of the two fields that identify a recorded provider. */
function checksProviderSelection()
{
  const rule = configuration.forbidden.find(checksProviderEntrypoints);
  const names = ['turn-binding.ts'];
  checkFieldOwner(rule, 'libs/events/models/providers/src/', names);
}

it('publishes the provider selection through model provider records', checksProviderSelection);

/** Find the contracts that describe saved changes to personal and company accounts. */
function checksConnectionEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-connections-main';
}

/** Expose account identifiers to the tools that check owners and OAuth scopes. */
function checksConnectionOwner()
{
  const rule = configuration.forbidden.find(checksConnectionEntrypoints);
  const names = ['accounts.ts', 'identifiers.ts', 'oauth.ts', 'profiles.ts', 'secret-reference.ts'];
  const folder = 'libs/events/connections/main/src/';
  checkFieldOwner(rule, folder, names);
  const main = configuration.forbidden.find(checksEventEntrypoints);
  const registry = new RegExp(main.to.pathNot);
  expect(registry.test(eventsSource + 'connections.ts')).toBe(false);
  expect(registry.test(eventsSource + 'mcp-events.ts')).toBe(false);
}

it('lets only the connection package publish account contracts', checksConnectionOwner);

/** Locate the private survey checks used by welcome commands and the event registry. */
function onboardingEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-agents-onboarding';
}

/** Expose the checked answers without exposing the internal ciphertext shape. */
function onboardingRecords()
{
  const rule = configuration.forbidden.find(onboardingEntrypoints);
  const folder = 'libs/events/agents/onboarding/src/';
  checkFieldOwner(rule, folder, ['survey.ts', 'survey-choices.ts', 'onboarding.ts']);
  const published = new RegExp(rule.to.pathNot);
  expect(published.test(folder + 'ciphertext.ts')).toBe(false);
}
it('keeps private survey checks in the onboarding package', onboardingRecords);

/** Locate the common assistant records shared by grants, session readers and the Computer. */
function assistantEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-agents-main';
}

/** Keep creation, kind and grant checks with the assistant that owns them. */
function assistantRecords()
{
  const rule = configuration.forbidden.find(assistantEntrypoints);
  const modules = ['assistant.ts', 'assistant.types.ts', 'assistant-grant.ts', 'kinds.ts'];
  checkFieldOwner(rule, 'libs/events/agents/main/src/', modules);
}
it('publishes the shared assistant records from Agents', assistantRecords);

/** Find the shared text check used by both the survey and Memory. */
function memoryTextEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-memory-text';
}

/** Find the package shared by the writers and readers of private turn records. */
function memoryContextEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-memory-context';
}

/** Find the schemas for saved Memory revisions and maintenance. */
function memoryRecordEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-memory-records';
}

const registryEntries = [
  ['audit-events-only-in-registry', 'libs/events/audit/src/audit-events.ts'],
  ['bridge-events-only-in-registry', 'libs/events/computers/bridge/src/bridge-events.ts'],
  ['mcp-events-only-in-registry', 'libs/events/tools/records/src/mcp-events.ts'],
  ['routine-events-only-in-registry', 'libs/events/routines/records/src/routine-events.ts'],
];

/** Keep event registration private to the registry even though its imports cross packages. */
function restrictRegistration(name, target)
{
  function matches(rule)
  {
    return rule.name === name;
  }
  const rule = configuration.forbidden.find(matches);
  const appRule = applicationTests.forbidden.find(matches);
  expect(appRule).toEqual(rule);
  expect(rule?.severity).toBe('error');
  const allowed = new RegExp(rule.from.pathNot);
  const blocked = new RegExp(rule.to.path);
  expect(blocked.test(target)).toBe(true);
  expect(allowed.test(eventsSource + 'registry.ts')).toBe(true);
  expect(allowed.test(eventsSource + 'parse.ts')).toBe(false);
  expect(allowed.test('apps/server/src/' + eventsSource + 'registry.ts')).toBe(false);
}

it.each(registryEntries)('keeps %s private to the registry', restrictRegistration);

/** Find the built-in tool definitions used to review the Memory catalogue. */
function memoryCatalogueEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-memory-catalogue';
}

/** Find only the names and private receipts that a Computer needs for Recall. */
function memoryRecallEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-memory-recall';
}

/** Find the session rules shared by admission and the Computer. */
function sessionEntrypoints(rule)
{
  return rule.name === 'public-entry-only-libs-events-conversations-session';
}

/** Require readers of the session rules and their types to import their owner directly. */
function sessionContracts()
{
  const rule = configuration.forbidden.find(sessionEntrypoints);
  const files = ['session-configuration.ts', 'session-configuration.types.ts'];
  checkFieldOwner(rule, 'libs/events/conversations/session/src/', files);
}

it('publishes session rules and types from the same conversation package', sessionContracts);

/** Protect private modules and require each Memory check to come from its current owner. */
function allowsTheSharedMemoryContract()
{
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  const textRule = configuration.forbidden.find(memoryTextEntrypoints);
  checkFieldOwner(textRule, 'libs/events/memory/text/src/', ['memory-text.ts']);
  expect(publicEntrypoints.test(eventsSource + 'internal/memory-text.ts')).toBe(false);
  const contextRule = configuration.forbidden.find(memoryContextEntrypoints);
  const records = ['memory-context.ts', 'memory-context.types.ts', 'values.ts'];
  checkFieldOwner(contextRule, 'libs/events/memory/context/src/', records);
  const nestedContext = expect(publicEntrypoints.test(eventsSource + 'internal/memory-context.ts'));
  nestedContext.toBe(false);
  const revisions = configuration.forbidden.find(memoryRecordEntrypoints);
  checkFieldOwner(revisions, 'libs/events/memory/records/src/', ['memory.ts']);
  const catalogue = configuration.forbidden.find(memoryCatalogueEntrypoints);
  checkFieldOwner(catalogue, 'libs/events/memory/catalogue/src/', ['memory-recall.ts']);
  const recall = configuration.forbidden.find(memoryRecallEntrypoints);
  const receipts = ['memory-server-id.ts', 'recall-receipt.ts'];
  checkFieldOwner(recall, 'libs/events/memory/recall/src/', receipts);
  checkEventVisibility(publicEntrypoints);
}

it('allows declared Memory contracts and refuses private event modules',
  allowsTheSharedMemoryContract);

const handlerChecks = [
  {
    name: 'handler-attempt-only-in-queue-and-test',
    target: 'libs/handlers/queue/src/attempt.ts',
    source: 'libs/handlers/queue/src/queue.ts',
    test: 'tests/integration/handlers/queue/test/gateway-attempt.test.ts',
  },
  {
    name: 'handler-job-key-only-in-queue-and-test',
    target: 'libs/handlers/queue/src/job-key.ts',
    source: 'libs/handlers/queue/src/queue.ts',
    test: 'tests/integration/handlers/dispatch/test/conversation-jobs.test.ts',
  },
  {
    name: 'handler-scan-only-in-upgrade-and-tests',
    target: 'libs/handlers/dispatcher/src/upgrade-scan.ts',
    source: 'libs/handlers/dispatcher/src/upgrade.ts',
    test: 'tests/integration/handlers/dispatch/test/upgrade.test.ts',
  },
];

/** Keep the inspection of individual jobs and upgrades within their owning package and tests. */
function checkHandlerImport(example)
{
  function matches(rule)
  {
    return rule.name === example.name;
  }
  const rule = configuration.forbidden.find(matches);
  const appRule = applicationTests.forbidden.find(matches);
  expect(appRule).toEqual(rule);
  expect(rule?.severity).toBe('error');
  const allowed = new RegExp(rule.from.pathNot);
  const blocked = new RegExp(rule.to.path);
  expect(blocked.test(example.target)).toBe(true);
  expect(allowed.test(example.source)).toBe(true);
  expect(allowed.test(example.test)).toBe(true);
  expect(allowed.test('apps/ops/src/worker.ts')).toBe(false);
  expect(allowed.test('tests/integration/handlers/queue/test/runtime.test.ts')).toBe(false);
}

it.each(handlerChecks)('limits $name to its callers', checkHandlerImport);

function checksLibraryBoundary(name, from, allowed) {
  const rule = configuration.forbidden.find(candidate => candidate.name === name);
  expect(rule.severity).toBe('error');
  expect(new RegExp(rule.from.path).test(from)).toBe(true);
  const blocked = new RegExp(rule.to.path);
  expect(blocked.test(allowed)).toBe(false);
  expect(blocked.test('libs/models/src/index.ts')).toBe(true);
  expect(blocked.test('libs/another-backend/src/index.ts')).toBe(true);
}

it.each([
  ['events-are-independent', 'libs/events/src/index.ts', 'libs/events/src/data.ts'],
  ['web-only-uses-browser-contracts', 'apps/web/src/main.ts', 'libs/protocol/src/index.ts'],
])('%s also rejects model and future backend imports', checksLibraryBoundary);

const accountSource = 'libs/tools/accounts/';
const restrictedCases = [
  {
    rule: 'private-chat-fixture-only-in-plan-tests',
    target: 'tests/fixtures/models-requests/test/private-chat.ts',
    allowed: [
      'apps/server/test/support/models/private-plan-chats.ts',
    ],
  },
  {
    rule: 'gateway-delivery-only-in-its-tests',
    target: 'tests/fixtures/models-gateway/test/gateway-delivery-fixture.ts',
    allowed: [
      'apps/ops/test/workers/dispatch/worker-gateway.test.ts',
      'apps/server/test/support/connections/personal-key.ts',
      'tests/integration/models/delivery/test/gateway-delivery.test.ts',
      'tests/integration/models/delivery/test/gateway-reload.test.ts',
      'tests/integration/models/delivery/test/ports.test.ts',
    ],
  },
  {
    rule: 'authz-backfill-only-in-replay-and-tests',
    target: 'libs/authz/backfill/src/backfill.ts',
    allowed: [
      'libs/authz/main/src/members.ts',
      'libs/authz/backfill/test/backfill.test.ts',
      'tests/integration/authz/routines/test/routine-guards.test.ts',
    ],
  },
  {
    rule: 'account-hint-only-in-needs-and-proof',
    target: accountSource + 'personal/src/personal-connection-hint.ts',
    allowed: [
      accountSource + 'personal/src/personal-connection-needs.ts',
      'apps/server/test/connections/profiles/personal-connection-setup.test.ts',
    ],
  },
  {
    rule: 'company-oauth-only-in-custody-tests',
    target: accountSource + 'company/src/company-oauth.ts',
    allowed: ['tests/integration/models/credential-custody/test/connection-custody.test.ts'],
  },
  {
    rule: 'provider-revocation-only-in-custody-tests',
    target: accountSource + 'oauth/revocation/src/oauth-revoke-worker.ts',
    allowed: ['tests/integration/models/credential-custody/test/connection-custody.test.ts'],
  },
  {
    rule: 'account-maintenance-only-in-cleanup-and-proof',
    target: accountSource + 'maintenance/src/connection-reconciliation.ts',
    allowed: [
      accountSource + 'maintenance/src/connection-cleanup.ts',
      accountSource + 'maintenance/src/connection-scan.ts',
      'tests/integration/models/credential-custody/test/connection-custody.test.ts',
      'tests/integration/models/credential-custody/test/bearer-connections.test.ts',
    ],
  },
];

/** Check both the named test callers and attempts to bypass them from product code. */
function restrictImports(example)
{
  function matches(candidate)
  {
    return candidate.name === example.rule;
  }
  const rule = configuration.forbidden.find(matches);
  const appRule = applicationTests.forbidden.find(matches);
  expect(appRule).toEqual(rule);
  expect(rule?.severity).toBe('error');
  const target = new RegExp(rule.to.path);
  const matchesTarget = target.test(example.target);
  expect(matchesTarget).toBe(true);
  const allowed = new RegExp(rule.from.pathNot);
  for (const path of example.allowed)
  {
    const exact = allowed.test(path);
    expect(exact).toBe(true);
    const prefixed = allowed.test('apps/server/src/' + path);
    expect(prefixed).toBe(false);
    const suffixed = allowed.test(path + '.ts');
    expect(suffixed).toBe(false);
  }
  const server = allowed.test('apps/server/src/main.ts');
  expect(server).toBe(false);
  const worker = allowed.test('apps/ops/src/worker.ts');
  expect(worker).toBe(false);
  const otherTest = allowed.test('apps/server/test/another.test.ts');
  expect(otherTest).toBe(false);
  const account = allowed.test(accountSource + 'profiles/admin/src/profile-list.ts');
  expect(account).toBe(false);
}

it.each(restrictedCases)('limits direct imports of $target', restrictImports);

/** Confirm that a public package path still cannot expose a private provider request. */
function checkAccountSteps()
{
  function findsRule(candidate)
  {
    return candidate.name === 'oauth-steps-only-in-tool-accounts';
  }
  const rule = configuration.forbidden.find(findsRule);
  const testRule = applicationTests.forbidden.find(findsRule);
  expect(rule?.severity).toBe('error');
  expect(testRule).toEqual(rule);
  const target = new RegExp(rule.to.path);
  const caller = new RegExp(rule.from.pathNot);
  expect(target.test(accountSource + 'oauth/provider/src/oauth-exchange.ts')).toBe(true);
  expect(target.test(accountSource + 'oauth/retention/src/oauth-retained-access.ts')).toBe(true);
  expect(target.test(accountSource + 'oauth/consent/src/personal-oauth-actions.ts')).toBe(false);
  expect(caller.test(accountSource + 'oauth/renewal/src/oauth-refresh-worker.ts')).toBe(true);
  expect(caller.test('apps/server/src/main.ts')).toBe(false);
  expect(caller.test('libs/tools/account-setup/src/open.ts')).toBe(false);
  expect(caller.test('apps/server/test/oauth.test.ts')).toBe(false);
}

it('keeps provider requests and retained credentials inside tool accounts', checkAccountSteps);

const consentFixtureRules = [
  ['oauth-start-only-in-accounts-and-consent', 'start/src/oauth-callback.ts',
    'tests/fixtures/credentials/src/consent.ts'],
  ['oauth-exchange-only-in-accounts-and-provider', 'consent/src/oauth-worker.ts',
    'tests/fixtures/credentials/src/provider.ts'],
  ['oauth-attempt-only-in-accounts-and-custody', 'start/src/oauth-attempt.ts',
    'tests/integration/models/credential-custody/test/connection-custody.test.ts'],
];

/** Reject copied fixtures and callers that skip the member’s sign-in checks. */
function restrictConsentFixture(name, step, file)
{
  function matches(rule)
  {
    return rule.name === name;
  }
  const rule = configuration.forbidden.find(matches);
  expect(rule?.severity).toBe('error');
  expect(applicationTests.forbidden.find(matches)).toEqual(rule);
  const target = new RegExp(rule.to.path);
  const allowed = new RegExp(rule.from.pathNot);
  expect(target.test(accountSource + 'oauth/' + step)).toBe(true);
  expect(allowed.test(file)).toBe(true);
  expect(allowed.test(file + '.copy.ts')).toBe(false);
  expect(allowed.test('apps/server/src/main.ts')).toBe(false);
}

it.each(consentFixtureRules)('limits the account fixture for %s', restrictConsentFixture);

const senderSource = 'libs/tools/mcp/sender/src/mcp-dispatch.ts';
const brokerSource = 'libs/tools/credentials/broker/src/credential-broker.ts';
const deliverySource = 'libs/tools/credentials/broker/src/personal-mcp-dispatch.ts';
const releaseSource = 'libs/tools/credentials/release/src/credential-release.ts';
const toolDeliverySteps = [
  ['mcp-sender-only-in-gateway-and-launchers', senderSource, 'apps/agent-gateway/src/tool-listener.ts'],
  ['credential-delivery-only-in-mcp-sender', deliverySource, senderSource],
  ['credential-broker-only-in-delivery-and-tests', brokerSource, deliverySource],
  ['credential-release-only-in-broker-and-tests', releaseSource, brokerSource],
  ['routine-release-only-in-credential-release',
    'libs/tools/credentials/routine-release/src/routine-company-release.ts', releaseSource],
];

/** Limit each step from a permit to a private credential to the step before it. */
function checkToolDeliveryStep(name, step, caller)
{
  function matches(rule)
  {
    return rule.name === name;
  }
  const rule = configuration.forbidden.find(matches);
  expect(rule?.severity).toBe('error');
  expect(applicationTests.forbidden.find(matches)).toEqual(rule);
  expect(existsSync(step)).toBe(true);
  const target = new RegExp(rule.to.path);
  const allowed = new RegExp(rule.from.pathNot);
  expect(target.test(step)).toBe(true);
  expect(allowed.test(caller)).toBe(true);
  expect(allowed.test('apps/approver/src/main.ts')).toBe(false);
  expect(allowed.test('apps/server/src/main.ts')).toBe(false);
  expect(allowed.test('libs/models/decisions/handler/src/decision.ts')).toBe(false);
}

it.each(toolDeliverySteps)('limits tool delivery through %s', checkToolDeliveryStep);
