/** @file Keep ownership checks tied to the code choosing each recorded event. */

import { expect, test } from 'vitest';
import { eventWriters } from './event-writers.mjs';

const upload = `
  async function uploadFile(options) {
    const scanned = await saveFile(options);
    const { type, details } = scanned;
    const command = { eventId, type, value: details };
    await fileCommand(store, command);
  }`;

function eventNames(selector) {
  const writers = eventWriters('upload.ts', selector + upload);
  function name(writer) {
    expect(writer.operation).toBe('uploadFile');
    return writer.type;
  }
  return writers.map(name);
}

function checkBothChoices() {
  const selector = `
    async function saveFile(options) {
      if (options.infected) return { type: 'file.rejected' as const, details };
      return { type: 'file.uploaded' as const, details };
    }`;
  expect(eventNames(selector)).toEqual(['file.rejected', 'file.uploaded']);
}

test('checks both event choices returned by a local upload helper', checkBothChoices);

const fileImport = "import { FileEventType as FileRecord } from '@opencrane/events-files/names';";

/** Follow both scan outcomes when a helper uses the file catalogue under a local name. */
function namedUploadChoices()
{
  const selector = `
    function saveFile(options) {
      if (options.infected) return { type: FileRecord.Rejected, details };
      return { type: FileRecord.Uploaded, details };
    }`;
  const choices = eventNames(fileImport + selector);
  expect(choices).toEqual(['file.rejected', 'file.uploaded']);
}

test('keeps both file event names when a command unpacks the scan result', namedUploadChoices);

function checkForeignChoice() {
  const selector = `
    function saveFile(options) {
      if (options.changed) return { type: 'grant.given', details };
      return { type: 'file.uploaded', details };
    }`;
  expect(eventNames(selector)).toContain('grant.given');
}

test('reports a choice owned by another domain even on a conditional path', checkForeignChoice);

function checkOpaqueChoices() {
  const selectors = [
    '',
    'function saveFile() { return opaque(); }',
    "function saveFile() { return { type: 'file.uploaded', ...extra }; }",
    "function saveFile() { return { type: 'file.uploaded', [key]: other }; }",
    "function saveFile() { if (skip) return remote(); return { type: 'file.uploaded' }; }",
  ];
  for (const selector of selectors) {
    expect(eventNames(selector)).toEqual(['unresolved type']);
  }
}

test('keeps unknown and overwritten event fields visible', checkOpaqueChoices);

function checkShadowedHelper() {
  const selector = "function saveFile() { return { type: 'file.uploaded' }; }";
  const shadowed = upload.replace('uploadFile(options)', 'uploadFile(options, saveFile)');
  const writers = eventWriters('upload.ts', selector + shadowed);
  expect(writers[0].type).toBe('unresolved type');
}

test('ignores another function with the same name as a supplied helper', checkShadowedHelper);

const decisionImport = "import { DecisionEventType } from '@opencrane/events-decisions';";
const renamedImport = "import { DecisionEventType as Decision } from '@opencrane/events-decisions';";

/** Read a single writer so a missing or duplicate result fails even when its name is correct. */
function recordedType(code)
{
  const results = eventWriters('record.ts', code);
  expect(results).toHaveLength(1);
  return results[0].type;
}

/** Resolve the file writer only when it uses the runtime declaration from the file catalogue. */
function fileWriter()
{
  const other = "import { FileEventType as FileRecord } from '@opencrane/events-files';";
  const typeOnly =
    "import type { FileEventType as FileRecord } from '@opencrane/events-files/names';";
  const save = 'serverEvent({ type: FileRecord.Changed, data });';
  const shadow = 'function publish(FileRecord) {' + save + '}';
  expect(recordedType(fileImport + save)).toBe('agent.file_changed');
  expect(recordedType(other + save)).toBe('unresolved FileRecord.Changed');
  expect(recordedType(typeOnly + save)).toBe('unresolved FileRecord.Changed');
  expect(recordedType(fileImport + shadow)).toBe('unresolved FileRecord.Changed');
}

test('requires the file event catalogue to identify the workspace writer', fileWriter);

/** Identify a survey event only through its owning package. */
function onboardingWriter()
{
  const names =
    "import { OnboardingEventType as Saved } from '@opencrane/events-agents-onboarding/names';";
  const wrong =
    "import { OnboardingEventType as Saved } from '@opencrane/events-agents-onboarding';";
  const save = 'serverEvent({ type: Saved.SurveyStepSaved, data });';
  const shadow = 'function record(Saved) {' + save + '}';
  expect(recordedType(names + save)).toBe('onboarding.survey_step_saved');
  expect(recordedType(wrong + save)).toBe('unresolved Saved.SurveyStepSaved');
  expect(recordedType(names + shadow)).toBe('unresolved Saved.SurveyStepSaved');
}

test('requires the saved onboarding event names when checking a writer', onboardingWriter);

/** Require the routine catalogue even when the caller gives the import another name. */
function routineWriter()
{
  const source = "import { RoutineEventType as Routine } from '@opencrane/events-routines-records';";
  const other = "import { RoutineEventType as Routine } from '@opencrane/events-routines-state';";
  const body = 'serverEvent({ type: Routine.Paused, data });';
  const saved = recordedType(source + body);
  const unresolved = recordedType(other + body);
  expect(saved).toBe('routine.paused');
  expect(unresolved).toBe('unresolved Routine.Paused');
}

test('recognises routine events only from the named runtime export', routineWriter);

/** Accept a provider event only if its value comes from the provider catalogue. */
function providerWriter()
{
  const source = "import { ProviderEventType as Check } from '@opencrane/events-models-providers/choices';";
  const other = "import { ProviderEventType as Check } from '@opencrane/events-models-providers';";
  const body = 'appendProvider(store, silo, provider, member, id, Check.VerificationRecorded, data);';
  const saved = recordedType(source + body);
  const unresolved = recordedType(other + body);
  expect(saved).toBe('provider.verification_recorded');
  expect(unresolved).toBe('unresolved Check.VerificationRecorded');
}

test('requires the provider event choices when checking a provider append', providerWriter);

/** Match root allowances only when the writer imports the budget event names at runtime. */
function budgetWriter()
{
  const source = "import { BudgetEventType as Budget } from '@opencrane/events-fields/budget';";
  const other = "import { BudgetEventType as Budget } from '@opencrane/events-fields';";
  const allowance = 'append(Budget.RootAllowanceSet, data);';
  const stop = 'append(Budget.RootStopped, data);';
  const saved = recordedType(source + allowance);
  const stopped = recordedType(source + stop);
  const unresolved = recordedType(other + stop);
  expect(saved).toBe('budget.root_allowance_set');
  expect(stopped).toBe('budget.root_stopped');
  expect(unresolved).toBe('unresolved Budget.RootStopped');
}

test('checks the source of budget event names in append calls', budgetWriter);

/** Refuse similar exports that do not own the nightly event names. */
function nightlyWriter()
{
  const source = "import { MaintenanceEventType as Night } from '@opencrane/events-memory-records';";
  const other = "import { MaintenanceEventType as Night } from '@opencrane/memory';";
  const body = 'serverEvent({ type: Night.Recorded, data });';
  const saved = recordedType(source + body);
  const unresolved = recordedType(other + body);
  expect(saved).toBe('memory.maintenance_recorded');
  expect(unresolved).toBe('unresolved Night.Recorded');
}

test('requires the Memory event contract for nightly writes', nightlyWriter);

/** Resolve the cleanup receipt only through the package that owns Memory changes. */
function memoryCleanupWriter()
{
  const direct = "import { MemoryChangeEventType as Change } from '@opencrane/events-memory-changes';";
  const other = "import { MemoryChangeEventType as Change } from '@opencrane/memory-cleanup';";
  const body = 'serverEvent({ type: Change.CleanupRecorded, data });';
  expect(recordedType(direct + body)).toBe('memory.cleanup_recorded');
  expect(recordedType(other + body)).toBe('unresolved Change.CleanupRecorded');
  const shadow = 'function append(Change) { ' + body + ' }';
  expect(recordedType(direct + shadow)).toBe('unresolved Change.CleanupRecorded');
}

test('checks the owner of a Memory cleanup receipt', memoryCleanupWriter);

/** Follow named imports and local aliases through both event builders. */
function namedChoices()
{
  const direct = decisionImport + 'envelope(silo, subject, DecisionEventType.Recorded, data);';
  const alias = renamedImport + 'serverEvent({ type: Decision.ToolDispatchRecorded, data });';
  const recorded = recordedType(direct);
  const dispatched = recordedType(alias);
  expect(recorded).toBe('decision.recorded');
  expect(dispatched).toBe('tool.dispatch_recorded');
}

test('reads the event name from a direct or renamed Decisions import', namedChoices);

/** Check both sides of a choice even when the writer assigned it before the call. */
function conditionalChoice()
{
  const body = `
    function record(flag) {
      const type = flag ? Decision.Recorded : Decision.Missing;
      return envelope(silo, subject, type, data);
    }`;
  const results = eventWriters('record.ts', renamedImport + body);
  expect(results).toHaveLength(2);
  expect(results[0].type).toBe('decision.recorded');
  expect(results[1].type).toBe('unresolved Decision.Missing');
}

test('keeps an invalid alternative visible beside the imported event name', conditionalChoice);

/** Neither the local spelling nor a matching field proves the value came from Decisions. */
function refuseLookalikes()
{
  const body = 'envelope(silo, subject, Decision.Recorded, data);';
  const choices = [
    "import { DecisionEventType as Decision } from 'somewhere-else';",
    "import { DecisionRoute as Decision } from '@opencrane/events-decisions';",
    "import type { DecisionEventType as Decision } from '@opencrane/events-decisions';",
    "import { type DecisionEventType as Decision } from '@opencrane/events-decisions';",
    "import * as Decision from '@opencrane/events-decisions';",
    "import Decision from '@opencrane/events-decisions';",
    "const Decision = { Recorded: 'decision.recorded' };",
    '',
  ];
  for (const imports of choices)
  {
    const result = recordedType(imports + body);
    expect(result).toBe('unresolved Decision.Recorded');
  }
}

test('leaves other modules, values and erased imports unresolved', refuseLookalikes);

/** Check lexical scope where the writer uses the value, including a nested block. */
function localShadows()
{
  const body = 'envelope(silo, subject, Decision.Recorded, data);';
  const functions = [
    'function record(Decision) { ' + body + ' }',
    'function record() { const Decision = other; ' + body + ' }',
    'function record() { { const Decision = other; ' + body + ' } }',
    'function record({ Decision }) { ' + body + ' }',
  ];
  for (const writer of functions)
  {
    const result = recordedType(renamedImport + writer);
    expect(result).toBe('unresolved Decision.Recorded');
  }
}

test('does not borrow a named import through a shadowing declaration', localShadows);

/** Inherited keys and non-literal choices must remain visible to the owner check. */
function unrecognisedKeys()
{
  const choices = ['Decision.Missing', 'Decision.toString', 'Decision[choice]'];
  for (const choice of choices)
  {
    const body = 'envelope(silo, subject, ' + choice + ', data);';
    const result = recordedType(renamedImport + body);
    expect(result).toBe('unresolved ' + choice);
  }
}

test('keeps missing, inherited and dynamic keys unresolved', unrecognisedKeys);

/** Only the approval contract can supply a recorded decision or a request to retry. */
function namedApprovalEvents()
{
  const source = '@opencrane/events-tools-approvals/decision';
  const direct = "import { ApprovalEventType } from '" + source + "';";
  const alias = "import { ApprovalEventType as Approval } from '" + source + "';";
  const decision = 'envelope(silo, subject, ApprovalEventType.Decided, data);';
  const retry = 'envelope(silo, subject, Approval.RetryRequested, data);';
  const saved = recordedType(direct + decision);
  const requested = recordedType(alias + retry);
  expect(saved).toBe('approval.decided');
  expect(requested).toBe('approval.retry_requested');
}

test('recognises decisions and retries from the approval event contract', namedApprovalEvents);

/** Reject misleading imports and local bindings even when they have the right field name. */
function otherApprovalNames()
{
  const source = "import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';";
  const call = 'envelope(silo, subject, ApprovalEventType.Decided, data);';
  const alternatives = [
    source.replace('/decision', '/other') + call,
    source.replace('import {', 'import type {') + call,
    source.replace('ApprovalEventType', 'ApprovalChoice as ApprovalEventType') + call,
    source + 'function write(ApprovalEventType) { ' + call + ' }',
  ];
  for (const example of alternatives)
  {
    const name = recordedType(example);
    expect(name).toBe('unresolved ApprovalEventType.Decided');
  }
}

test('leaves shadowed and unrelated approval names unresolved', otherApprovalNames);

/** Resolve both normal and renamed imports at the catalogue's saved choice. */
function namedPermissionEvents()
{
  const module = '@opencrane/events-tools-permissions';
  const direct = "import { ToolPermissionEventType } from '" + module + "';";
  const alias = "import { ToolPermissionEventType as Permission } from '" + module + "';";
  const fields = 'const fields = { silo, subject, type: ToolPermissionEventType.ModeSet, data };';
  const aliased = fields.replace('ToolPermissionEventType', 'Permission');
  const save = 'serverEvent(fields);';
  const named = recordedType(direct + fields + save);
  const renamed = recordedType(alias + aliased + save);
  const expected = 'permission.tool_mode_set';
  expect(named).toBe(expected);
  expect(renamed).toBe(expected);
}

/** Reject a lookalike permission object even when its name matches the event owner. */
function otherPermissionNames()
{
  const source = "import { ToolPermissionEventType } from '@opencrane/events-tools-permissions';";
  const call = 'serverEvent({ type: ToolPermissionEventType.ModeSet, data });';
  const alternatives = [
    source.replace('events-tools-permissions', 'events') + call,
    source.replace('import {', 'import type {') + call,
    source.replace('ToolPermissionEventType', 'Modes as ToolPermissionEventType') + call,
    source + 'function write(ToolPermissionEventType) { ' + call + ' }',
  ];
  const expected = 'unresolved ToolPermissionEventType.ModeSet';
  for (const example of alternatives)
  {
    const name = recordedType(example);
    expect(name).toBe(expected);
  }
}

test('identifies a personal tool permission even under an import alias', namedPermissionEvents);
test('leaves shadowed and unrelated permission names unresolved', otherPermissionNames);

/** Resolve direct and renamed imports for calls seen by the gateway and their later review. */
function namedEffectEvents()
{
  const direct = "import { EffectEventType } from '@opencrane/events-effects';";
  const alias = "import { EffectEventType as Effect } from '@opencrane/events-effects';";
  const observed = 'envelope(silo, subject, EffectEventType.Observed, data);';
  const uncertain = 'envelope(silo, subject, Effect.Uncertain, data);';
  const resolved = 'envelope(silo, subject, Effect.Resolved, data);';
  const receipt = recordedType(direct + observed);
  const doubt = recordedType(alias + uncertain);
  const decision = recordedType(alias + resolved);
  expect(receipt).toBe('effect.observed');
  expect(doubt).toBe('effect.uncertain');
  expect(decision).toBe('effect.resolved');
}

/** Refuse a type import, a shadowed binding and names from other modules. */
function otherEffectNames()
{
  const direct = "import { EffectEventType } from '@opencrane/events-effects';";
  const call = 'envelope(silo, subject, EffectEventType.Resolved, data);';
  const unrelated = direct.replace('events-effects', 'events');
  const hidden = direct + 'function write(EffectEventType) { ' + call + ' }';
  const typeImport = direct.replace('import {', 'import type {');
  const otherName = direct.replace('EffectEventType', 'EffectReason as EffectEventType');
  const examples = [unrelated + call, hidden, typeImport + call, otherName + call, call];
  for (const example of examples)
  {
    const name = recordedType(example);
    expect(name).toBe('unresolved EffectEventType.Resolved');
  }
}

test('recognises all three effect events from their contract', namedEffectEvents);
test('leaves unrelated or unbound effect names unresolved', otherEffectNames);

/** Require the membership records module even when the command uses a local import name. */
function removalWriter()
{
  const direct = "import { MemberEvent as Member } from '@opencrane/events-people-membership/records';";
  const other = "import { MemberEvent as Member } from '@opencrane/events-people-membership';";
  const body = 'const proposal = { subject, silo, type: Member.Removed, data };' +
    'serverEvent(proposal);';
  const removal = recordedType(direct + body);
  const unresolved = recordedType(other + body);
  expect(removal).toBe('member.removed');
  expect(unresolved).toBe('unresolved Member.Removed');
}

/** Accept the initial owner list only through the ownership catalogue's runtime binding. */
function seedWriter()
{
  const direct = "import { OwnershipEventType as Change } from '@opencrane/events-people-ownership';";
  const shadow = 'function seed(Change) { envelope(silo, subject, Change.Seeded, data); }';
  const seed = recordedType(direct + 'envelope(silo, subject, Change.Seeded, data);');
  const unresolved = recordedType(direct + shadow);
  expect(seed).toBe('ownership.seeded');
  expect(unresolved).toBe('unresolved Change.Seeded');
}

test('recognises removal only through the membership records export', removalWriter);
test('recognises the initial owners only through the ownership catalogue', seedWriter);

/** Keep team creation distinct from a change to the membership of an existing team. */
function teamEventNames()
{
  const names = 'teamCreated as created, TeamMembershipEvent as Members';
  const source = "import { " + names + " } from '@opencrane/events-people-membership';";
  const request = 'envelope(silo, subject, ';
  const creation = recordedType(source + request + 'created, data);');
  const join = recordedType(source + request + 'Members.Added, data);');
  const departure = recordedType(source + request + 'Members.Removed, data);');
  expect(creation).toBe('team.created');
  expect(join).toBe('team.member_added');
  expect(departure).toBe('team.member_removed');
}

/** Reject a local value that hides the event import, a type import or a different package. */
function otherTeamNames()
{
  const direct = "import { teamCreated } from '@opencrane/events-people-membership';";
  const call = 'envelope(silo, subject, teamCreated, data);';
  const hidden = direct + 'function write(teamCreated) { ' + call + ' }';
  const otherPackage = direct.replace('events-people-membership', 'events');
  const otherName = direct.replace('teamCreated', 'teamCreatedDataSchema as teamCreated');
  const typeImport = direct.replace('import {', 'import type {');
  const alternatives = [hidden, otherPackage + call, otherName + call, typeImport + call];
  for (const example of alternatives)
  {
    const event = recordedType(example);
    expect(event).toBe('unresolved teamCreated');
  }
  const mistaken = recordedType(direct + 'envelope(silo, subject, teamCreated.Added, data);');
  expect(mistaken).toBe('unresolved teamCreated.Added');
}

test('recognises creation, joining and departure from the team contract', teamEventNames);
test('refuses to infer a team event from a different binding', otherTeamNames);

/** Resolve a remote or hosted registration only through the owning event module. */
function namedRegistrationEvents()
{
  const owner = '@opencrane/events-tools-registration/server';
  const direct = "import { ToolRegistrationEventType } from '" + owner + "';";
  const alias = "import { ToolRegistrationEventType as Server } from '" + owner + "';";
  const remote = 'envelope(silo, subject, ToolRegistrationEventType.Registered, data);';
  const hosted = 'saveToolCommand(store, binding, member, server, Server.Registered, data);';
  const envelope = recordedType(direct + remote);
  const command = recordedType(alias + hosted);
  const expected = 'mcp.server_registered';
  expect(envelope).toBe(expected);
  expect(command).toBe(expected);
}

/** Reject a registration inferred from an unrelated export or a shadowed identifier. */
function otherRegistrationNames()
{
  const owner = '@opencrane/events-tools-registration/server';
  const direct = "import { ToolRegistrationEventType as Server } from '" + owner + "';";
  const call = 'envelope(silo, subject, Server.Registered, data);';
  const wrongOwner = direct.replace('/server', '/source');
  const typeImport = direct.replace('import {', 'import type {');
  const wrongName = direct.replace('ToolRegistrationEventType', 'ToolServerSource');
  const local = direct + 'function write(Server) { ' + call + ' }';
  const examples = [wrongOwner + call, typeImport + call, wrongName + call, local, call];
  for (const example of examples)
  {
    const result = recordedType(example);
    expect(result).toBe('unresolved Server.Registered');
  }
}

test('recognises remote and hosted registrations from their contract', namedRegistrationEvents);
test('leaves unrelated and shadowed registration names unresolved', otherRegistrationNames);

const conversationImport =
  "import { ConversationEventType } from '@opencrane/events-conversations/names';";
const conversationAlias =
  "import { ConversationEventType as Chat } from '@opencrane/events-conversations/names';";

/** Follow a local helper that chooses the change before Server creates its envelope. */
function checkChatChoices()
{
  const body = `
    function commandType(input) {
      if (input.mode) return ConversationEventType.Created;
      if (input.stopTurnId) return ConversationEventType.TurnStopRequested;
      return ConversationEventType.MessagePosted;
    }
    function append(input) {
      const type = commandType(input);
      return serverEvent({ type, data });
    }`;
  const results = eventWriters('commands.ts', conversationImport + body);
  const checks = expect(results);
  checks.toMatchObject([
    { type: 'conversation.created' },
    { type: 'agent.turn_stop_requested' },
    { type: 'message.posted' },
  ]);
  const writer = 'serverEvent({ type: Chat.Closed, data });';
  const recorded = expect(recordedType(conversationAlias + writer));
  recorded.toBe('conversation.closed');
}

test('checks conversation creation, Stop, posting and named aliases', checkChatChoices);

/** Track the member’s archive choice and read position under their distinct event names. */
function checkPreferenceChoices()
{
  const archive = 'serverEvent({ type: Chat.ArchiveSet, data });';
  const read = 'serverEvent({ type: Chat.ReadAdvanced, data });';
  const archiveType = recordedType(conversationAlias + archive);
  const readType = recordedType(conversationAlias + read);
  expect(archiveType).toBe('conversation.archive_set');
  expect(readType).toBe('conversation.read_advanced');
}

test('recognises the two saved conversation preferences', checkPreferenceChoices);

/** Reject lookalikes even if they use the same key or come from another Events export. */
function checkChatLookalikes()
{
  const writer = 'serverEvent({ type: Chat.Closed, data });';
  const wrongOwner = "import { ConversationEventType as Chat } from '@opencrane/events';";
  const shadow = conversationAlias + 'function append(Chat) { return ' + writer + ' }';
  for (const sample of [wrongOwner + writer, shadow]) {
    const recorded = expect(recordedType(sample));
    recorded.toBe('unresolved Chat.Closed');
  }
  const missing = 'serverEvent({ type: Chat.Missing, data });';
  const recorded = expect(recordedType(conversationAlias + missing));
  recorded.toBe('unresolved Chat.Missing');
}

test('rejects shadowed or missing conversation event names', checkChatLookalikes);

/** Accept the requested and loaded route names only from the gateway contract. */
function gatewayWriters()
{
  const owner = "import { GatewayEventType as Routes } from '@opencrane/events-tools-gateway';";
  const unrelated = "import { GatewayEventType as Routes } from '@opencrane/events';";
  const event = 'envelope(silo, subject, Routes.Observed, data, id);';
  const member = 'envelope(silo, subject, Routes.MemberObserved, data, id);';
  const request = 'envelope(silo, subject, Routes.Requested, data, id);';
  const records = eventWriters('delivery.ts', owner + request + event + member);
  const checked = expect(records);
  checked.toMatchObject([
    { type: 'gateway.configuration_requested' },
    { type: 'gateway.configuration_observed' },
    { type: 'mcp.configuration_observed' },
  ]);
  const lookalike = expect(recordedType(unrelated + event));
  lookalike.toBe('unresolved Routes.Observed');
  const shadow = owner + 'function save(Routes) { return ' + member + ' }';
  const nested = expect(recordedType(shadow));
  nested.toBe('unresolved Routes.MemberObserved');
}

test('identifies the owner of gateway requests and both kinds of receipt', gatewayWriters);

/** Resolve both outcomes of profile control and account renewal against their own contracts. */
function connectionWriters()
{
  const source = `
    import { AccountEventType as Account } from '@opencrane/events-connections/accounts';
    import { ProfileEventType as Profile } from '@opencrane/events-connections/profiles';
    function saveAccount() {
      const type = first ? Account.Created : Account.Refreshed;
      return envelope(silo, subject, type, data, id);
    }
    function changeAccess() {
      const type = revoke ? Profile.Revoked : Profile.Disabled;
      return envelope(silo, subject, type, data, id);
    }`;
  const records = eventWriters('connections.ts', source);
  expect(records).toMatchObject([
    { operation: 'saveAccount', type: 'connection.created' },
    { operation: 'saveAccount', type: 'connection.refreshed' },
    { operation: 'changeAccess', type: 'connection.revoked' },
    { operation: 'changeAccess', type: 'connection.disabled' },
  ]);
}

test('recognises account and profile events on each branch of the write', connectionWriters);

/** A similar export from another contract must never inherit the recorded writer. */
function unrelatedConnectionNames()
{
  const wrong = "import { ProfileEventType as Profile } from '@opencrane/events-connections/accounts';";
  const call = 'envelope(silo, subject, Profile.Disabled, data, id);';
  expect(recordedType(wrong + call)).toBe('unresolved Profile.Disabled');
}

test('rejects a profile event imported from the account module', unrelatedConnectionNames);

/** Follow catalogue discovery through installation, replacement and a repeated inspection. */
function discoveryWriters()
{
  const owner = "import { ToolDiscoveryEventType as Discovery } from '@opencrane/events-tools-catalogue';";
  const first = 'appendMemoryPolicy(store, silo, Discovery.Discovered, data, sequence);';
  const next = 'envelope(silo, subject, Discovery.ToolsChanged, data, id);';
  const check = 'envelope(silo, subject, Discovery.Checked, data, id);';
  const records = eventWriters('catalogue.ts', owner + first + next + check);
  expect(records).toMatchObject([
    { type: 'mcp.server_discovered' },
    { type: 'mcp.tools_changed' },
    { type: 'mcp.catalogue_checked' },
  ]);
  const wrong = owner.replace('catalogue', 'catalogue/review');
  expect(recordedType(wrong + first)).toBe('unresolved Discovery.Discovered');
  expect(recordedType(wrong + check)).toBe('unresolved Discovery.Checked');
  const shadowed = owner + 'function send(Discovery) { ' + next + ' }';
  expect(recordedType(shadowed)).toBe('unresolved Discovery.ToolsChanged');
}

test('binds discovery events only to the catalogue module', discoveryWriters);

/** Keep dispatch admission visible to the audit even if Gateway renames the import. */
function admissionWriters()
{
  const owner = "import { ToolAdmissionEventType as Admission } from " +
    "'@opencrane/events-tools-calls/dispatch';";
  const save = 'envelope(silo, subject, Admission.DispatchAdmitted, data);';
  const wrong = owner.replace('calls/dispatch', 'calls/text');
  const shadowed = owner + 'function send(Admission) { ' + save + ' }';
  expect(recordedType(owner + save)).toBe('mcp.dispatch_admitted');
  expect(recordedType(wrong + save)).toBe('unresolved Admission.DispatchAdmitted');
  expect(recordedType(shadowed)).toBe('unresolved Admission.DispatchAdmitted');
}

test('recognises dispatch admission only through the tool call contract', admissionWriters);

/** Follow tool event names through the shared writer, including an import alias. */
function reviewWriters()
{
  const owner = "import { ToolReviewEventType as Review } from '@opencrane/events-tools-catalogue/review';";
  const save = 'saveToolCommand(store, binding, member, change, Review.ModeSet);';
  const publish = 'appendMemoryPolicy(store, silo, Review.Published, intent, sequence);';
  const records = eventWriters('review.ts', owner + save + publish);
  expect(records).toMatchObject([
    { type: 'mcp.tool_mode_set' },
    { type: 'mcp.server_published' },
  ]);
  const shadowed = owner + 'function save(Review) { ' + save + ' }';
  expect(recordedType(shadowed)).toBe('unresolved Review.ModeSet');
}

test('checks a saved tool choice against the review module and rejects a shadow', reviewWriters);

const hostedImport =
  "import { HostedImageEventType } from '@opencrane/events-tools-images';";
const imageAlias =
  "import { HostedImageEventType as Image } from '@opencrane/events-tools-images';";

/** Resolve all three choices made by the hosted image request and private worker. */
function hostedImageWriters()
{
  const retry = 'saveToolCommand(store, binding, member, server, Image.CheckRequested, data);';
  const claim = 'envelope(silo, subject, HostedImageEventType.ScanClaimed, data);';
  const receipt = 'envelope(silo, subject, Image.Checked, data);';
  const requested = recordedType(imageAlias + retry);
  const claimed = recordedType(hostedImport + claim);
  const checked = recordedType(imageAlias + receipt);
  expect(requested).toBe('mcp.image_check_requested');
  expect(claimed).toBe('mcp.image_scan_claimed');
  expect(checked).toBe('mcp.image_checked');
}

/** Leave lookalike event names unresolved unless the import binds to the exact owner. */
function otherImageNames()
{
  const call = 'envelope(silo, subject, Image.Checked, data);';
  const wrongOwner = imageAlias.replace('events-tools-images', 'events-digest');
  const typeOnly = imageAlias.replace('import {', 'import type {');
  const wrongSymbol = imageAlias.replace('HostedImageEventType', 'HostedImageVerdict');
  const hidden = imageAlias + 'function write(Image) { ' + call + ' }';
  const alternatives = [wrongOwner + call, typeOnly + call, wrongSymbol + call, hidden, call];
  for (const body of alternatives)
  {
    const actual = recordedType(body);
    expect(actual).toBe('unresolved Image.Checked');
  }
}

test('resolves hosted check requests, scan claims and receipts', hostedImageWriters);
test('leaves unrelated or shadowed image names unresolved', otherImageNames);

const reportImport =
  "import { ComputerReportType as Report } from '@opencrane/events-conversations-reports';";

/** Keep both outcomes visible when Server finishes an outstanding turn during chat closure. */
function checkTerminalReports()
{
  const command = `
    function appendTerminal(done) {
      const type = done ? Report.TurnCompleted : Report.TurnFailed;
      return serverEvent({ type, data });
    }`;
  const results = eventWriters('close-cleanup.ts', reportImport + command);
  const recorded = expect(results);
  recorded.toMatchObject([
    { operation: 'appendTerminal', type: 'agent.turn_completed' },
    { operation: 'appendTerminal', type: 'agent.turn_failed' },
  ]);
}

/** A matching property name alone cannot assign a report to Conversations. */
function rejectReportLookalikes()
{
  const writer = 'serverEvent({ type: Report.TurnFailed, data });';
  const wrong = "import { ComputerReportType as Report } from '@opencrane/events';";
  const shadow = reportImport + 'function append(Report) { ' + writer + ' }';
  for (const example of [wrong + writer, shadow]) {
    const result = recordedType(example);
    const recorded = expect(result);
    recorded.toBe('unresolved Report.TurnFailed');
  }
}

test('tracks both terminal reports during chat closure', checkTerminalReports);
test('refuses unrelated and shadowed Computer report names', rejectReportLookalikes);

/** Count instance commands only through the event module that defines the three names. */
function instanceEvents()
{
  const direct = "import { McpInstanceEventType } from '@opencrane/events-tools-instances';";
  const alias = direct.replace('McpInstanceEventType', 'McpInstanceEventType as Instance');
  const start = 'envelope(silo, subject, McpInstanceEventType.StartRequested, data);';
  const observed = 'envelope(silo, subject, Instance.Observed, data);';
  const stop = 'envelope(silo, subject, Instance.StopRequested, data);';
  const unrelated = alias.replace('events-tools-instances', 'events-tools-images');
  const local = alias + 'function write(Instance) { ' + stop + ' }';
  const startName = recordedType(direct + start);
  const reportedName = recordedType(alias + observed);
  const stopName = recordedType(alias + stop);
  const wrongOwner = recordedType(unrelated + stop);
  const hidden = recordedType(local);
  expect(startName).toBe('mcp.instance_start_requested');
  expect(reportedName).toBe('mcp.instance_observed');
  expect(stopName).toBe('mcp.instance_stop_requested');
  expect(wrongOwner).toBe('unresolved Instance.StopRequested');
  expect(hidden).toBe('unresolved Instance.StopRequested');
}

test('recognises only instance events from the instance contract', instanceEvents);

/** Check both request operations through direct imports, including aliases. */
function addonEvents()
{
  const direct = "import { AddonEventType } from '@opencrane/events-tools-requests';";
  const alias = direct.replace('AddonEventType', 'AddonEventType as Addon');
  const request = 'envelope(silo, subject, AddonEventType.Requested, data);';
  const decision = 'envelope(silo, subject, Addon.Decided, data);';
  const wrongModule = alias.replace('events-tools-requests', 'tools-addons');
  const local = alias + 'function write(Addon) { ' + decision + ' }';
  const requestName = recordedType(direct + request);
  const decisionName = recordedType(alias + decision);
  const unrelated = recordedType(wrongModule + decision);
  const hidden = recordedType(local);
  expect(requestName).toBe('addon.requested');
  expect(decisionName).toBe('addon.decided');
  expect(unrelated).toBe('unresolved Addon.Decided');
  expect(hidden).toBe('unresolved Addon.Decided');
}

test('counts the request and its decision only under their event contract', addonEvents);

const domainsModule = '@opencrane/events-egress/domains';
const websiteImport = "import { egressDomainsEvent as Websites } from '" + domainsModule + "';";
const saveWebsites = 'serverEvent({ subject, type: Websites.type, commandId, data });';

/** Match the exact catalogue entry when an administrator changes the allowed websites. */
function websiteWriter()
{
  const direct = websiteImport.replace(' as Websites', '');
  const save = saveWebsites.replace('Websites', 'egressDomainsEvent');
  expect(recordedType(direct + save)).toBe('egress.domains_set');
  expect(recordedType(websiteImport + saveWebsites)).toBe('egress.domains_set');
}

test('recognises the event type of the saved website policy', websiteWriter);

/** A similar import, unrelated member or local parameter cannot stand in for the catalogue. */
function otherWebsiteWriters()
{
  const other = websiteImport.replace(domainsModule, '@opencrane/events-egress');
  const otherEvent = websiteImport.replace('egressDomainsEvent', 'otherEvent');
  const typeOnly = websiteImport.replace('import {', 'import type {');
  const shadow = websiteImport + 'function write(Websites) { ' + saveWebsites + ' }';
  const otherField = saveWebsites.replace('Websites.type', 'Websites.area');
  const unresolved = 'unresolved Websites.type';
  expect(recordedType(other + saveWebsites)).toBe(unresolved);
  expect(recordedType(otherEvent + saveWebsites)).toBe(unresolved);
  expect(recordedType(typeOnly + saveWebsites)).toBe(unresolved);
  expect(recordedType(shadow)).toBe(unresolved);
  expect(recordedType(websiteImport + otherField)).toBe('unresolved Websites.area');
}

test('rejects an unrelated or shadowed website event', otherWebsiteWriters);

const controlContract = '@opencrane/events-computers-control/control';
const takeoverImport = "import { TakeoverEvent as Control } from '" + controlContract + "';";
const savePause = 'envelope(silo, subject, Control.Paused, data);';

/** Check every proposed outcome even when one saved event is chosen from a local table. */
function pauseEvents()
{
  const decisions = [
    takeoverImport,
    'const choices = {',
    '  [Phase.Pausing]: Control.Pausing,',
    '  [Phase.Paused]: Control.Paused,',
    '  [Phase.Failed]: Control.Failed,',
    '};',
    'function appendControl(phase) { envelope(silo, subject, choices[phase], data); }',
  ];
  const source = decisions.join('\n');
  const writers = eventWriters('pause.ts', source);
  expect(writers).toHaveLength(3);
  expect(writers[0].type).toBe('takeover.pausing');
  expect(writers[1].type).toBe('takeover.paused');
  expect(writers[2].type).toBe('takeover.failed');
  for (const writer of writers)
    expect(writer.operation).toBe('appendControl');
}

/** Reject local substitutes even if they have the name and fields of the control contract. */
function uncheckedPauseEvents()
{
  const unresolved = 'unresolved Control.Paused';
  const foreign = takeoverImport.replace(controlContract, '@opencrane/computers-viewing');
  const alias = takeoverImport.replace('TakeoverEvent', 'TakeoverPreparation');
  const namespace = "import * as Control from '" + controlContract + "';";
  const types = takeoverImport.replace('import {', 'import type {');
  const shadow = takeoverImport + 'function write(Control) { ' + savePause + ' }';
  expect(recordedType(foreign + savePause)).toBe(unresolved);
  expect(recordedType(alias + savePause)).toBe(unresolved);
  expect(recordedType(namespace + savePause)).toBe(unresolved);
  expect(recordedType(types + savePause)).toBe(unresolved);
  expect(recordedType(shadow)).toBe(unresolved);
}

test('counts every pause outcome from the named control contract', pauseEvents);
test('leaves shadowed, type-only, namespace and unrelated imports unresolved', uncheckedPauseEvents);

const delegationContract = '@opencrane/events-computers/delegation';
const turnImport = "import { ComputerTurnEventType } from '" + delegationContract + "';";
const delegationImport = "import { DelegationEventType as Task } from '" + delegationContract + "';";
const beginTurn = 'serverEvent({ type: ComputerTurnEventType.Started, data });';
const beginDelegation = 'serverEvent({ type: Task.Started, data });';

/** Resolve two different starts from the same module, including the local alias. */
function delegationWriters()
{
  const imports = turnImport + delegationImport;
  const turn = expect(recordedType(imports + beginTurn));
  turn.toBe('computer.turn_started');
  const delegation = expect(recordedType(imports + beginDelegation));
  delegation.toBe('delegation.started');
  const closed = expect(recordedType(imports + beginTurn.replace('Started', 'Closed')));
  closed.toBe('computer.turn_closed');
  const completed = expect(recordedType(imports + beginDelegation.replace('Started', 'Completed')));
  completed.toBe('delegation.completed');
}

/** Never recognise a field from the neighbouring export or a name without its runtime import. */
function uncheckedDelegationWriters()
{
  const wrongTurn = expect(recordedType(turnImport + beginTurn.replace('Started', 'Completed')));
  wrongTurn.toBe('unresolved ComputerTurnEventType.Completed');
  const wrongTask = expect(recordedType(delegationImport + beginDelegation.replace('Started', 'Closed')));
  wrongTask.toBe('unresolved Task.Closed');

  const foreign = delegationImport.replace(delegationContract, controlContract);
  const wrongName = delegationImport.replace('DelegationEventType', 'DelegationOutcome');
  const namespace = "import * as Task from '" + delegationContract + "';";
  const typeClause = delegationImport.replace('import {', 'import type {');
  const namedType = delegationImport.replace('{ Delegation', '{ type Delegation');
  const shadow = delegationImport + 'function save(Task) { ' + beginDelegation + ' }';
  const shadowed = expect(recordedType(shadow));
  shadowed.toBe('unresolved Task.Started');
  for (const source of [foreign, wrongName, namespace, typeClause, namedType]) {
    const unverified = expect(recordedType(source + beginDelegation));
    unverified.toBe('unresolved Task.Started');
  }
}

test('distinguishes Computer turn and delegation records from one owner', delegationWriters);
test('rejects mixed fields and unverified delegation imports', uncheckedDelegationWriters);
