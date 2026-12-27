/** @file Exercise nightly Memory preparation, spending and replay without starting a Computer. */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz-fixture';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import { memoryMaintenanceRecordedDataSchema } from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { memoryPrepareHandler } from '@opencrane/memory-preparation/handler';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { providerSecretRef } from '@opencrane/models-providers-registry';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { losslessJson } from '@opencrane/events-json';
import { history } from '@opencrane/event-store/event-history';
import { catalogueDigest, toolReviewDigest } from '@opencrane/events-tools-revisions';
import { preparationReceiver } from '@opencrane/memory-preparation/receiver';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';
import { prepareNightlyMaintenance } from '@opencrane/memory-maintenance/maintenance-preparation';
import { maintenanceDetail, maintenanceStatus } from '@opencrane/memory-maintenance-history';
import { messageObjectSchema } from '@opencrane/protocol-json';

import {
  MessageField, SharedEvent, AccessRole, AssistantKind, WorkStatus, GrantResource,
} from '../../conversations/examples.ts';
import { DeliveryExample } from '../delivery/examples.ts';
import {
  ProviderEvent, BindingExample,
} from '../../models/providers/examples.ts';
import { IntegrationExample } from '../../tools/integrations/support/examples.ts';

/** Keep the selected maintenance examples independent of production choices. */
const NightExample = {
  /** Decline the request before dispatch. */
  Refused: 'refused',
  /** Save consent to spend money on a selected Memory scope. */
  Bound: 'memory.maintenance_bound',
  /** Save the decision for one night on that scope. */
  Recorded: 'memory.maintenance_recorded',
  /** Keep the scope private to one person. */
  Personal: 'person',
  /** Block dispatch until maintenance has qualified. */
  NotQualified: 'qualification_blocked',
  /** Bill maintenance to this team. */
  Payer: 'payer',
  /** Select a scope for the current night. */
  Due: 'due',
  /** Apply this limit to all paying groups. */
  Global: 'global',
  /** Apply this limit to a single paying group. */
  PayingGroup: 'paying_group',
  /** Identify the issuer of the signed binding. */
  Server: 'opencrane-server',
  /** Decline to spend when a provider is missing. */
  MissingProvider: 'provider_unavailable',
  /** Require named parameters on a maintenance tool. */
  ObjectSchema: 'object',
  /** Show which change the reviewed tool can make. */
  CorrectFact: 'Correct a saved fact',
  /** Use the installed provider route for this model. */
  Hosted: 'hosted',
  /** Record an agreed spending limit for one root. */
  Allowance: 'budget.root_allowance_set',
  /** Reserve a root for the selected night. */
  Prepared: 'prepared',
  /** Mark that preparation began before its reply was lost. */
  Preparing: 'preparing',
  /** Reject an approval that no longer matches the binding. */
  BindingChanged: 'binding_changed',
  /** Reject a fact whose contents changed after selection. */
  InputChanged: 'input_changed',
  /** Deny a request issued outside its processing window. */
  WindowMissed: 'window_missed',
  /** Hold a new request while another night is unresolved. */
  Occupied: 'scope_occupied',
} as const;

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof databases>>;
let directory: string;
let options: Parameters<typeof prepareNightlyMaintenance>[0];
let runner: ProjectionRunner;
let projection: ReturnType<typeof memoryProjection>;
let authorisation: ReturnType<typeof memberAuthorisation>;
let factPosition: number;
let factData: EventPayload;
let serial = 0;
const scopeId = memoryScopeId('acme', NightExample.Personal, 'dreamer');
const nightId = 'a'.repeat(64);
const inputRevision = 'b'.repeat(64);
const date = '2026-10-12';
const savedEventShape = z.object({ type: z.string(), source: z.string() });
type CandidateChange = { skipGrant?: string; skipReceipt?: string;
  payingGroupId?: string; model?: string };

/** Read the first intent inside its original processing window. */
function firstNight()
{
  return new Date('2026-10-12T02:05:00.000Z');
}

/** Check the first change of binding on the next date. */
function secondNight()
{
  return new Date('2026-10-13T02:05:00.000Z');
}

/** Check a changed fact on the following date. */
function thirdNight()
{
  return new Date('2026-10-14T02:05:00.000Z');
}

/** Save the test event under the same identity that would have issued it. */
async function append(subject: string, type: string, data: EventPayload)
{
  serial++;
  const id = `night-prepare-${serial}`;
  let source: string = 'test';
  let principal: { kind: typeof MessageField.Human | typeof MessageField.System; id: string } =
    { kind: MessageField.Human, id: 'dreamer' };
  if (type === NightExample.Bound) {
    source = NightExample.Server;
    const bound = z.object({ memberId: z.string() });
    const membership = bound.parse(data);
    principal = { kind: MessageField.Human, id: membership.memberId };
  }
  if (type === NightExample.Recorded) {
    source = 'opencrane-nightly';
    principal = { kind: MessageField.System, id: 'nightly-memory' };
  }
  const now = new Date();
  const saved: EventEnvelope = { ...event(id, subject, type), silo: 'acme', data,
    source, commandId: id, principal, time: now.toISOString() };
  const command = { event: saved, expectedSequence: await nats.store.head(subject),
    historyChecked: true as const };
  assert.equal((await nats.store.append(command)).status, WorkStatus.Appended);
  return saved;
}

/** Bind maintenance to an active member with a fact in a private scope. */
async function setup()
{
  serial = 0;
  nats = await natsFixture();
  fga = await openfga();
  storage = await databases();
  directory = await mkdtemp('/tmp/night-prepare-');
  const binding = await createStore(fga.apiUrl, 'acme');
  const auth = memberAuthorisation(binding);
  authorisation = auth;
  const keys = memoryKeys(directory);
  const db = pgDb(storage.queue);
  runner = new ProjectionRunner(db, nats.reader, createLogger('night-prepare'));
  projection = memoryProjection({ decrypt: keys.decrypt });
  await runner.initialise(projection);
  const member = await append('member-dreamer', SharedEvent.MemberJoined, {
    memberId: 'dreamer', role: AccessRole.Member, email: 'dreamer@example.test',
    displayName: 'Dreamer',
  });
  await auth.handler.handle(member, db);
  const team = await append('team-payer', IntegrationExample.TeamCreated, {
    teamId: NightExample.Payer, name: 'Payer', createdBy: 'dreamer',
  });
  await auth.handler.handle(team, db);
  const membership = await append('team-payer', IntegrationExample.TeamMemberAdded, {
    teamId: NightExample.Payer, memberId: 'dreamer', addedBy: 'dreamer',
  });
  await auth.handler.handle(membership, db);
  const assistant = await append('assistant-dreamer-assistant', SharedEvent.AssistantCreated, {
    assistantId: 'dreamer-assistant', kind: AssistantKind.Personal, ownerId: 'dreamer',
  });
  await auth.handler.handle(assistant, db);
  const identity = { silo: 'acme', scopeId, scopeKind: NightExample.Personal,
    ownerId: 'dreamer', memoryId: 'fact-one', revision: 1 };
  keys.provision(identity);
  const ciphertext = keys.encrypt(identity, 'Private test fact');
  const { silo: _silo, ...factIdentity } = identity;
  const fact = await append(`scope-${scopeId}`, 'memory.written', {
    schemaVersion: 1, ...factIdentity, kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
    sources: [], dependsOn: [], ...ciphertext,
  });
  factPosition = await nats.store.head(fact.subject);
  factData = fact.data;
  await append(`scope-${scopeId}`, NightExample.Bound, {
    scopeId, scopeKind: NightExample.Personal, ownerId: 'dreamer', memberId: 'dreamer',
    assistantId: 'dreamer-assistant', payingGroupId: NightExample.Payer, enabled: true,
    acceptedCapCents: 100, revision: 1,
  });
  await runner.run(projection);

  /** Resolve the owner of the scope when the route checks the session. */
  function memberId()
  {
    return Promise.resolve('dreamer');
  }
  options = { silo: 'acme', store: nats.store, db, binding,
    feed: { memberId } };
}

/** Release each service and the encryption keys created for this night. */
async function cleanup()
{
  await storage?.close();
  await fga?.close();
  await nats?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}
beforeEach(setup, 120_000);
afterEach(cleanup);

type Admission = NonNullable<Parameters<typeof prepareNightlyMaintenance>[4]>;
type Candidate = Awaited<ReturnType<typeof candidateNight>>;
type NightData = z.infer<typeof messageObjectSchema>;

/** Give one candidate its own facts, permissions, model and due date. */
async function candidateNight(digit: string, change: CandidateChange = {})
{
  const ownerId = `candidate-${digit}`;
  const assistantId = `candidate-assistant-${digit}`;
  const candidateScopeId = memoryScopeId('acme', NightExample.Personal, ownerId);
  const member = await append(`member-${ownerId}`, SharedEvent.MemberJoined, {
    memberId: ownerId, role: AccessRole.Member, email: `${ownerId}@example.test`,
    displayName: ownerId,
  });
  await authorisation.handler.handle(member, options.db);
  const membership = await append('team-payer', IntegrationExample.TeamMemberAdded, {
    teamId: NightExample.Payer, memberId: ownerId, addedBy: 'dreamer',
  });
  await authorisation.handler.handle(membership, options.db);
  const assistant = await append(`assistant-${assistantId}`, SharedEvent.AssistantCreated, {
    assistantId, kind: AssistantKind.Personal, ownerId,
  });
  await authorisation.handler.handle(assistant, options.db);
  const identity = { silo: 'acme', scopeId: candidateScopeId, scopeKind: NightExample.Personal,
    ownerId, memoryId: 'candidate-fact', revision: 1 };
  const keys = memoryKeys(directory);
  keys.provision(identity);
  const ciphertext = keys.encrypt(identity, 'Candidate private fact');
  const { silo: _silo, ...factIdentity } = identity;
  await append(`scope-${candidateScopeId}`, 'memory.written', {
    schemaVersion: 1, ...factIdentity, kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
    sources: [], dependsOn: [], ...ciphertext,
  });
  const position = await nats.store.head(`scope-${candidateScopeId}`);
  await append(`scope-${candidateScopeId}`, NightExample.Bound, {
    scopeId: candidateScopeId, scopeKind: NightExample.Personal, ownerId, memberId: ownerId,
    assistantId, payingGroupId: change.payingGroupId ?? NightExample.Payer, enabled: true,
    acceptedCapCents: 100, revision: 1,
  });
  const grants: [string, string][] = [[GrantResource.Model, BindingExample.Alternative], ['mcp_server',
    'memory'],
    ['memory_read', candidateScopeId], ['memory_write', candidateScopeId]];
  for (const [kind, resourceId] of grants) {
    if (kind === change.skipGrant)
      continue;
    for (const granteeKind of [AccessRole.Member, BindingExample.Assistant]) {
      const granteeId = granteeKind === AccessRole.Member ? ownerId : assistantId;
      const grant = await append(grantStream(kind, resourceId), 'grant.given', {
        resourceType: kind, resourceId, granteeKind, granteeId, grantedBy: ownerId,
      });
      if (kind !== change.skipReceipt || granteeKind !== AccessRole.Member) {
        await authorisation.handler.handle(grant, options.db);
      }
    }
  }
  await append(`computer-${assistantId}`, 'computer.ready', {
    assistantId, computerId: `computer-${digit}`, generation: 1,
  });
  await append('provider-primary', 'provider.model_binding_set', {
    providerId: 'primary', revision: 4, changedBy: ownerId,
    expectedProviderSequence: 0, previousBindingSequence: 0,
    kind: BindingExample.Assistant, dependantId: assistantId, task: 'chat_turn',
    state: BindingExample.Active, model: change.model ?? BindingExample.Alternative,
  });
  const firstDigit = digit[0];
  assert.ok(firstDigit);
  const candidateNightId = firstDigit.repeat(64);
  const due = await append(`scope-${candidateScopeId}`, NightExample.Recorded, {
    scopeId: candidateScopeId, nightId: candidateNightId,
    batchKey: 'c'.repeat(64), inputRevision: 'd'.repeat(64), date: '2026-10-19',
    bindingRevision: 1, memberId: ownerId, acceptedCapCents: 100,
    intendedAt: '2026-10-19T02:00:00.000Z', selectedAt: '2026-10-19T02:00:01.000Z',
    inputRefs: [{ memoryId: 'candidate-fact', revision: 1, position, expiresAt: null }],
    action: NightExample.Due, reason: null,
  });
  return { ownerId, assistantId, scopeId: candidateScopeId,
    nightId: candidateNightId, due };
}

/** Check the candidate during the period allowed for preparation. */
function candidateTime()
{
  return new Date('2026-10-19T02:05:00.000Z');
}

/** Require the stated refusal and confirm the candidate received no money. */
async function expectCandidateRefusal(candidate: Candidate,
  admission: Admission, reason: string)
{
  const result = await prepareNightlyMaintenance(options, candidate.scopeId,
    candidate.nightId, candidateTime, admission);
  const resultCheck = expect(result);
  resultCheck.toMatchObject({ outcome: NightExample.Refused, reason, dispatch: 'disabled' });

  /** Select only roots associated with the candidate under test. */
  function matches(candidateRoot: BudgetActor['state']['roots'][number])
  {
    return candidateRoot.requesterId === candidate.ownerId;
  }
  const roots = admission.actor.state.roots.filter(matches);
  assert.equal(roots.length, 0);
}

/** Remove one prerequisite at a time and require the corresponding refusal. */
async function checkAccessAndProviderRefusals(
  admission: Admission,
  secrets: ReturnType<typeof providerSecrets>, reference: string,
  correctionRevision: string)
{
  const missing = await candidateNight('a', { skipGrant: GrantResource.Model });
  await expectCandidateRefusal(missing, admission, 'access_denied');
  const behind = await candidateNight('b', { skipReceipt: GrantResource.Model });
  await expectCandidateRefusal(behind, admission, 'access_unavailable');
  const wrongPayer = await candidateNight('c', { payingGroupId: 'wrong-payer' });
  await expectCandidateRefusal(wrongPayer, admission, 'access_denied');
  const revoked = await candidateNight('d');
  const revokedEvent = await append(grantStream(GrantResource.Model, BindingExample.Alternative),
    'grant.revoked', {
    resourceType: GrantResource.Model, resourceId: BindingExample.Alternative,
      granteeKind: AccessRole.Member,
    granteeId: revoked.ownerId, revokedBy: revoked.ownerId,
  });
  await authorisation.handler.handle(revokedEvent, options.db);
  await expectCandidateRefusal(revoked, admission, 'access_denied');
  const unsupported = await candidateNight('e', { model: 'gpt-6-astra' });
  await expectCandidateRefusal(unsupported, admission, NightExample.MissingProvider);
  const unpriced = await candidateNight('7', { model: 'unpriced-model' });
  await expectCandidateRefusal(unpriced, admission, 'price_unavailable');
  await secrets.remove(reference);
  const missingKey = await candidateNight('f');
  await expectCandidateRefusal(missingKey, admission, NightExample.MissingProvider);
  await secrets.save(reference, 'test-only-key');
  await append('mcp-memory', 'mcp.tool_mode_set', {
    serverId: 'memory', connectionId: 'server', toolName: 'correct',
    toolRevision: correctionRevision, mode: IntegrationExample.Ask, setBy: 'dreamer',
  });
  const ask = await candidateNight('1');
  await expectCandidateRefusal(ask, admission, 'access_denied');
  await append('mcp-memory', 'mcp.tool_mode_set', {
    serverId: 'memory', connectionId: 'server', toolName: 'correct',
    toolRevision: correctionRevision, mode: IntegrationExample.Allow, setBy: 'dreamer',
  });
  await append('mcp-memory', IntegrationExample.Published, {
    serverId: 'memory', publishedBy: 'dreamer',
  });
  const deploymentKey = await candidateNight('9');
  await expectCandidateRefusal(deploymentKey, { ...admission, managedCalls: false },
    NightExample.MissingProvider);
  const unqualified = await candidateNight('0');

  /** Fail the local check for a qualified installation. */
  function missingQualification()
  {
    return Promise.reject(new Error('Test qualification unavailable'));
  }
  await expectCandidateRefusal(unqualified,
    { ...admission, qualification: missingQualification }, 'access_unavailable');
}

/** Exercise each spending limit and a competing call made during allocation. */
async function checkBudgetRefusals(
  admission: Admission,
  firstRoot: BudgetActor['state']['roots'][number])
{
  const { actor } = admission;
  const global = await candidateNight('2');
  await actor.configure({ scope: NightExample.Global, dailyCeilingCents: 0,
    ceilingCents: 0, setBy: 'dreamer' });
  await expectCandidateRefusal(global, admission, 'budget_unavailable');
  await actor.configure({ scope: NightExample.Global, dailyCeilingCents: 2000,
    ceilingCents: 20000, setBy: 'dreamer' });
  const group = await candidateNight('3');
  await actor.configure({ scope: NightExample.PayingGroup, scopeId: NightExample.Payer,
    ceilingCents: 0, setBy: 'dreamer' });
  await expectCandidateRefusal(group, admission, 'budget_unavailable');
  await actor.configure({ scope: NightExample.PayingGroup, scopeId: NightExample.Payer,
    ceilingCents: 20000, setBy: 'dreamer' });
  const assistant = await candidateNight('4');
  await actor.configure({ scope: BindingExample.Assistant, scopeId: assistant.assistantId,
    ceilingCents: 0, setBy: 'dreamer' });
  await expectCandidateRefusal(assistant, admission, 'budget_unavailable');

  const race = await candidateNight('5');
  await actor.configure({ scope: NightExample.Global, dailyCeilingCents: 1,
    ceilingCents: 1, setBy: 'dreamer' });
  const originalSet = actor.setRootAllowance.bind(actor);
  let started = false;

  /** Keep the competing call independent of a change to the member’s permission. */
  function fresh()
  {
    return Promise.resolve();
  }

  /** Reserve one competing call immediately before granting the allowance. */
  async function beginBeforeAllocation<Args extends Parameters<typeof actor.setRootAllowance>>(
    ...args: Args
  )
  {
    if (!started) {
      started = true;
      const maintenance = firstRoot.maintenance!;
      const call = { requesterId: firstRoot.requesterId,
        assistantId: firstRoot.assistantId, payingGroupId: firstRoot.payingGroupId,
        conversationId: firstRoot.conversationId, turnId: 'other-turn',
        threadId: firstRoot.threadId, computerId: firstRoot.computerId,
        generation: firstRoot.generation, model: maintenance.model,
        priceTableId: maintenance.priceTableId, providerId: maintenance.providerId,
        bindingSequence: maintenance.bindingSequence, requestId: 'competing-call',
        contextDigest: '0'.repeat(64) };
      await actor.beginCall(call, fresh);
    }
    return originalSet(args[0], args[1], args[2]);
  }
  const setSpy = vi.spyOn(actor, 'setRootAllowance');
  setSpy.mockImplementation(beginBeforeAllocation);
  try {
    const result = await prepareNightlyMaintenance(options, race.scopeId,
      race.nightId, candidateTime, admission);
    const resultCheck = expect(result);
    resultCheck.toMatchObject({ allowanceCents: 100, dispatch: 'disabled' });
  } finally {
    setSpy.mockRestore();
  }
  assert.equal(actor.state.reservations.length, 1);
  await actor.configure({ scope: NightExample.Global, dailyCeilingCents: 2000,
    ceilingCents: 20000, setBy: 'dreamer' });
}

/** Read every saved field before and after rebuilding the maintenance table. */
async function savedNights(scope: string)
{
  const query = 'SELECT data FROM memory_maintenance_runs WHERE silo=$1 AND scope_id=$2 ORDER BY position';
  const records = await options.db.query<{ data: NightData }>(query, ['acme', scope]);
  for (const record of records.rows) {
    messageObjectSchema.parse(record.data);
  }
  return records;
}

/** Recover a saved refusal after losing its HTTP reply, then rebuild it from events. */
async function originalNight()
{
  await append(`scope-${scopeId}`, NightExample.Recorded, {
    scopeId, nightId, batchKey: 'c'.repeat(64), inputRevision, date,
    bindingRevision: 1, memberId: 'dreamer', acceptedCapCents: 100,
    intendedAt: `${date}T02:00:00.000Z`, selectedAt: `${date}T02:00:01.000Z`,
    inputRefs: [{ memoryId: 'fact-one', revision: 1, position: factPosition,
      expiresAt: null }], action: NightExample.Refused, reason: NightExample.NotQualified,
  });
  await runner.run(projection);
  // Observe outbound HTTP and every append through the real preparation options.
  // Catch a network call or saved root, allowance, charge or computer start.
  const outbound = vi.spyOn(globalThis, 'fetch');
  outbound.mockResolvedValue(new Response('{}'));
  const appendedTypes: string[] = [];
  const originalAppend = nats.store.append.bind(nats.store);
  let lostReply = false;

  /** Record the original response but fail before the caller receives it. */
  async function appendWithLostReply(command: Parameters<typeof nats.store.append>[0])
  {
    const result = await originalAppend(command);
    const savedEvent = savedEventShape.safeParse(command.event);
    if (savedEvent.success)
      appendedTypes.push(savedEvent.data.type);
    if (!lostReply && savedEvent.success &&
        savedEvent.data.type === NightExample.Recorded &&
        savedEvent.data.source === NightExample.Server) {
      lostReply = true;
      throw new Error('Reply lost after append');
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(appendWithLostReply);
  const first = await prepareNightlyMaintenance(options, scopeId, nightId, firstNight);
  const firstCheck = expect(first);
  firstCheck.toMatchObject({ outcome: DeliveryExample.Unconfirmed, nightId, dispatch: 'disabled' });
  const repeated = await prepareNightlyMaintenance(options, scopeId, nightId, firstNight);
  const restarted = await prepareNightlyMaintenance(options, scopeId, nightId, firstNight);
  const restartedCheck = expect(restarted);
  restartedCheck.toEqual(repeated);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.MissingProvider,
    nightId, dispatch: 'disabled' });
  await runner.run(projection);
  const outboundCheck = expect(outbound);
  outboundCheck.not.toHaveBeenCalled();
  outbound.mockRestore();
  const scope = { scopeId, scopeKind: NightExample.Personal, ownerId: 'dreamer' };
  const status = await maintenanceStatus(options, scope, 'dreamer', 'test-secret');
  const statusCheck = expect(status);
  statusCheck.toMatchObject({ status: NightExample.Refused, dispatch: 'disabled' });
  const responseCheck = expect(status.history[0]);
  responseCheck.toMatchObject({ reason: NightExample.MissingProvider });
  const stringifyCheck = expect(JSON.stringify(status.history[0]));
  stringifyCheck.not.toContain('acceptedCapCents');
  const privateStatus = expect(maintenanceStatus(options, scope, 'intruder', 'test-secret'));
  await privateStatus.rejects.toThrow();
  const before = await savedNights(scopeId);
  await runner.rebuild(projection);
  const appendedTypesCheck = expect(appendedTypes);
  appendedTypesCheck.toEqual([NightExample.Recorded]);
  appendSpy.mockRestore();
  const after = await savedNights(scopeId);
  const rowsCheck = expect(after.rows);
  rowsCheck.toEqual(before.rows);
}
it('keeps one original night when managed admission is unavailable', originalNight);

/** Bind the selected model and approve the correction tool for a maintenance call. */
async function managedInstallation()
{
  const actor = new BudgetActor(nats.store, 'acme', firstNight);
  await actor.start(2000, 20000, NightExample.Payer);
  await append('provider-primary', ProviderEvent.Created, {
    providerId: 'primary', provider: 'openai', name: 'Primary', revision: 1,
    changedBy: 'dreamer',
  });
  const keyCommand = `night-prepare-${serial + 1}`;
  const reference = providerSecretRef('acme', 'primary', keyCommand);
  const secrets = providerSecrets(`${directory}/providers`);
  await secrets.save(reference, 'test-only-key');
  await append('provider-primary', ProviderEvent.KeySaved, {
    providerId: 'primary', revision: 2, changedBy: 'dreamer', secretRef: reference,
  });
  await append('provider-primary', ProviderEvent.ModelsSelected, {
    providerId: 'primary', revision: 3, changedBy: 'dreamer', models: ['gpt-6-astra'],
  });
  await append('provider-primary', ProviderEvent.ModelsSelected, {
    providerId: 'primary', revision: 4, changedBy: 'dreamer', models: [BindingExample.Alternative],
  });
  await append('budget-acme', ProviderEvent.Enabled, {
    providerId: 'primary', revision: 4, changedBy: 'dreamer',
    expectedProviderSequence: 0,
  });
  const definition = losslessJson(JSON.stringify({ name: 'correct',
    inputSchema: { type: NightExample.ObjectSchema }, annotations: {
      readOnlyHint: false, destructiveHint: false } }));
  const tool = { name: 'correct', revision: definition.digest, reviewed: true,
    readOnly: false, destructive: false, costCents: 0,
    review: { action: NightExample.CorrectFact, consequence: 'Replace one fact',
      targetArgument: 'memoryId', fields: ['memoryId'], stepUp: false },
    definition: definition.canonical };
  await append('mcp-memory', IntegrationExample.Registered, { serverId: 'memory',
    kind: NightExample.Hosted, locator: `registry.example.test/opencrane/server@sha256:${'a'.repeat(64)}`,
    registeredBy: 'dreamer' });
  const checkedAtDate = new Date();
  const checkedAt = checkedAtDate.toISOString();
  const reviewLifetimeMs = 300_000;
  const expiry = new Date(checkedAtDate.getTime() + reviewLifetimeMs);
  const expiresAt = expiry.toISOString();
  await append('mcp-memory', 'mcp.server_discovered', { serverId: 'memory',
    connectionId: 'server', accountMode: IntegrationExample.NoAccount, tools: [tool], toolCount: 1,
    schemaDigest: catalogueDigest([tool]), checkedAt, expiresAt });
  const policy = await readToolPolicy(nats.store, 'acme', 'memory');
  await append('mcp-memory', 'mcp.server_reviewed', { serverId: 'memory',
    catalogueDigest: catalogueDigest([tool]), connectionId: 'server',
    accountMode: IntegrationExample.NoAccount, policyRevision: policy.policyRevision, reviewedBy: 'dreamer',
    tools: [{ name: 'correct', revision: tool.revision,
      reviewDigest: toolReviewDigest(tool), mode: IntegrationExample.Allow }] });
  await append('mcp-memory', IntegrationExample.Published, {
    serverId: 'memory', publishedBy: 'dreamer',
  });

  /** Keep the chosen installation eligible until confirmation. */
  function stillQualified()
  {}

  /** Provide a local qualification without launching a Computer. */
  function qualified()
  {
    return Promise.resolve({ confirm: stillQualified });
  }
  const admission = { actor, secrets, managedCalls: true, qualification: qualified };
  return { actor, secrets, reference, tool, admission };
}

/** Request admission while the eligible night is still current. */
function eligibleTime()
{
  return new Date('2026-10-19T02:05:00.000Z');
}

/** Repeat the original request after its window has ended. */
function afterEligibleWindow()
{
  return new Date('2026-10-19T02:16:00.000Z');
}

/** Hold the reply after saving the original allowance and the resulting status. */
function losePreparationReplies()
{
  const originalAppend = nats.store.append.bind(nats.store);
  let rootReplyLost = false;
  let replyLost = false;

  /** Lose the first reply for the saved root and the first reply for the run. */
  async function losePreparedReply(command: Parameters<typeof nats.store.append>[0])
  {
    const result = await originalAppend(command);
    const savedEvent = savedEventShape.safeParse(command.event);
    if (!rootReplyLost && result.status === WorkStatus.Appended && savedEvent.success &&
        savedEvent.data.type === NightExample.Allowance) {
      rootReplyLost = true;
      throw new Error('Root reply lost after append');
    }
    if (!replyLost && savedEvent.success &&
        savedEvent.data.type === NightExample.Recorded &&
        savedEvent.data.source === NightExample.Server) {
      replyLost = true;
      throw new Error('Reply lost after append');
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(losePreparedReply);

  /** Check that the budget writer saved the root before the request failed. */
  function confirm()
  {
    assert.equal(rootReplyLost, true);
  }
  return { appendSpy, confirm };
}

/** Exercise the actual HTTP receiver with a saved intent and a lost budget reply. */
async function beginPreparation(due: EventEnvelope, admission: Admission)
{

  /** Connect the HTTP receiver to the same permissions and budget as the direct requests. */
  function prepare(receivedScope: string, receivedNight: string)
  {
    return prepareNightlyMaintenance(options, receivedScope, receivedNight,
      eligibleTime, admission);
  }
  const receive = preparationReceiver(prepare);
  /** Node's listener returns immediately while the request completes asynchronously. */
  function handle(request: Parameters<typeof receive>[0], response: Parameters<typeof receive>[1])
  {
    void receive(request, response);
  }

  const server = createServer(handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Test server unavailable');
    const handler = memoryPrepareHandler(`http://127.0.0.1:${address.port}`);

    /** Fail immediately if the HTTP handler attempts to read a projection. */
    function query(): never
    {
      throw new Error('Unexpected database query');
    }
    const transaction: Query = { query };
    const lost = expect(handler.handle(due, transaction));
    await lost.rejects.toThrow();
  } finally {
    server.close();
    await once(server, 'close');
  }
}

/** Try the request again after access changes and the original window has closed. */
async function recoverPreparation(candidate: Candidate, admission: Admission)
{
  const { ownerId, assistantId, scopeId: eligibleScopeId, nightId: eligibleId } = candidate;
  await append(`scope-${eligibleScopeId}`, NightExample.Bound, {
    scopeId: eligibleScopeId, scopeKind: NightExample.Personal, ownerId, memberId: ownerId,
    assistantId, payingGroupId: NightExample.Payer, enabled: true,
    acceptedCapCents: 100, revision: 2,
  });
  const afterLostRoot = await prepareNightlyMaintenance(options, eligibleScopeId, eligibleId,
    afterEligibleWindow, admission);
  const afterLostRootCheck = expect(afterLostRoot);
  afterLostRootCheck.toMatchObject({ outcome: DeliveryExample.Unconfirmed, nightId: eligibleId });
  const repeatReads = [
    prepareNightlyMaintenance(options, eligibleScopeId, eligibleId, afterEligibleWindow, admission),
    prepareNightlyMaintenance(options, eligibleScopeId, eligibleId, afterEligibleWindow, admission),
  ];
  const [repeated, concurrent] = await Promise.all(repeatReads);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toMatchObject({ outcome: NightExample.Prepared, nightId: eligibleId,
    allowanceCents: 100, dispatch: 'disabled' });
  const concurrentCheck = expect(concurrent);
  concurrentCheck.toEqual(repeated);
  return repeated;
}

/** Check saved money and identity after reopening the budget writer. */
async function checkRoot(
  candidate: Candidate, admission: Admission, repeated: Awaited<ReturnType<typeof recoverPreparation>>,
)
{
  const { actor } = admission;
  const { ownerId, assistantId, scopeId: eligibleScopeId, nightId: eligibleId } = candidate;
  const budgetRows = await history(nats.store, 'budget-acme', 'acme');

  /** Select the event that set the original allowance. */
  function isRoot(row: (typeof budgetRows)[number])
  {
    return row.event.type === NightExample.Allowance;
  }
  const rootEvent = budgetRows.find(isRoot);
  if (!rootEvent)
    throw new Error('Saved maintenance root missing');
  const savedRoot = budgetRootAllowanceSetDataSchema.parse(rootEvent.event.data);
  const savedReceipt = expect(repeated);
  savedReceipt.toMatchObject({ rootId: savedRoot.rootId });
  const { rootId: _savedRootId, ...savedBinding } = savedRoot;
  await actor.setRootAllowance(savedBinding);
  const restartedActor = new BudgetActor(nats.store, 'acme', firstNight);
  await restartedActor.start(2000, 20000, NightExample.Payer);
  const restarted = await prepareNightlyMaintenance(options, eligibleScopeId, eligibleId,
    afterEligibleWindow, { ...admission, actor: restartedActor });
  const restartedCheck = expect(restarted);
  restartedCheck.toEqual(repeated);

  /** Find roots belonging to the same member and assistant. */
  function matchingRoot(root: BudgetActor['state']['roots'][number])
  {
    return root.requesterId === ownerId && root.assistantId === assistantId;
  }
  const roots = actor.state.roots.filter(matchingRoot);
  assert.equal(roots.length, 1);
  const responseCheck = expect(roots[0]);
  responseCheck.toMatchObject({ payingGroupId: NightExample.Payer, allowanceCents: 100 });
  const storedAllowance = budgetRootAllowanceSetDataSchema.strip();
  const rootPayload = storedAllowance.parse(roots[0]);
  const { rootId: _rootId, ...rootBinding } = rootPayload;
  const overLimit = expect(actor.setRootAllowance({ ...rootBinding, allowanceCents: 101 }));
  await overLimit.rejects.toThrow('Invalid maintenance allowance');
  const fractional = expect(actor.setRootAllowance({ ...rootBinding, allowanceCents: 100.5 }));
  await fractional.rejects.toThrow('Invalid root allowance');
  assert.equal(actor.state.reservations.length, 0);
  assert.equal(restartedActor.state.roots.length, 1);
  assert.equal(restartedActor.state.reservations.length, 0);
  const onlyRoot = roots[0];
  assert.ok(onlyRoot);
  return { restartedActor, rootId: onlyRoot.rootId };
}

/** Compare the private run detail with what the administrator can see after replay. */
async function checkSavedRun(candidate: Candidate, rootId: string)
{
  const { scopeId: eligibleScopeId, ownerId } = candidate;
  await runner.run(projection);
  const scope = { scopeId: eligibleScopeId, scopeKind: NightExample.Personal, ownerId };
  const status = await maintenanceStatus(options, scope, ownerId, 'test-secret');
  const statusCheck = expect(status);
  statusCheck.toMatchObject({ status: NightExample.Preparing, dispatch: 'disabled' });
  const visibleRun = expect(status.history[0]);
  visibleRun.toMatchObject({ action: NightExample.Prepared });
  const detail = await maintenanceDetail(options, scope, status.history[0]!.runId, 'test-secret');
  const detailCheck = expect(detail);
  detailCheck.toMatchObject({ rootId, allowanceCents: 100,
    money: { status: DeliveryExample.Unavailable } });
  const before = await savedNights(eligibleScopeId);
  await runner.rebuild(projection);
  const after = await savedNights(eligibleScopeId);
  const rowsCheck = expect(after.rows);
  rowsCheck.toEqual(before.rows);
}

/** Prepare one allowance, recover the saved result and check concurrent refusals. */
async function eligibleNight()
{
  const { secrets, reference, tool, admission } = await managedInstallation();
  const candidate = await candidateNight('6');
  const { appendSpy, confirm } = losePreparationReplies();
  await beginPreparation(candidate.due, admission);
  confirm();
  const repeated = await recoverPreparation(candidate, admission);
  appendSpy.mockRestore();
  const { restartedActor, rootId } = await checkRoot(candidate, admission, repeated);
  await checkSavedRun(candidate, rootId);
  const currentAdmission = { ...admission, actor: restartedActor };
  await checkAccessAndProviderRefusals(currentAdmission, secrets, reference, tool.revision);
  await checkBudgetRefusals(currentAdmission, restartedActor.state.roots[0]!);
  const outboundDuringReplay = vi.spyOn(globalThis, 'fetch');
  outboundDuringReplay.mockRejectedValue(new Error('External call during replay'));
  try {
    const replayActor = new BudgetActor(nats.store, 'acme', firstNight);
    await replayActor.start(2000, 20000, NightExample.Payer);
    await runner.rebuild(projection);
    assert.equal(replayActor.state.roots.length, 2);
    assert.equal(replayActor.state.reservations.length, 1);
    const responseCheck = expect(replayActor.state.reservations[0]);
    responseCheck.toMatchObject({ amountCents: 0 });
    const outboundDuringReplayCheck = expect(outboundDuringReplay);
    outboundDuringReplayCheck.not.toHaveBeenCalled();
  } finally {
    outboundDuringReplay.mockRestore();
  }
  const retired = await candidateNight('8');
  const expectedProviderSequence = await nats.store.head('provider-primary');
  await append('provider-primary', 'provider.retired', {
    providerId: 'primary', revision: 3, changedBy: 'dreamer',
    expectedProviderSequence, choices: [],
  });
  await expectCandidateRefusal(retired, currentAdmission, NightExample.MissingProvider);
}
it('admits one eligible night with one exact root and allowance', eligibleNight);

/** Store a separate intent for the given date, binding and fact revision. */
async function claimNight(claimDate: string, claimId: string, bindingRevision: number,
  action: typeof NightExample.Due | typeof NightExample.Refused = NightExample.Refused)
{
  await append(`scope-${scopeId}`, NightExample.Recorded, {
    scopeId, nightId: claimId, batchKey: 'e'.repeat(64), inputRevision,
    date: claimDate, bindingRevision, memberId: 'dreamer', acceptedCapCents: 100,
    intendedAt: `${claimDate}T02:00:00.000Z`,
    selectedAt: `${claimDate}T02:00:01.000Z`,
    inputRefs: [{ memoryId: 'fact-one', revision: 1, position: factPosition,
      expiresAt: null }], action,
    reason: action === NightExample.Due ? null : NightExample.NotQualified,
  });
}

/** Distinguish a wrong revision from a change made after selection. */
async function bindingChecks()
{
  const revisionNightId = '4'.repeat(64);
  await claimNight('2026-10-17', revisionNightId, 99);

  /** Read the request for an invalid binding while the window is open. */
  function revisionNight()
  {
    return new Date('2026-10-17T02:05:00.000Z');
  }
  const revisionResult = await prepareNightlyMaintenance(options, scopeId,
    revisionNightId, revisionNight);
  const revisionResultCheck = expect(revisionResult);
  revisionResultCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.BindingChanged });

  const changedNightId = '5'.repeat(64);
  await claimNight('2026-10-18', changedNightId, 1);
  await append(`scope-${scopeId}`, NightExample.Bound, {
    scopeId, scopeKind: NightExample.Personal, ownerId: 'dreamer', memberId: 'dreamer',
    assistantId: 'dreamer-assistant', payingGroupId: NightExample.Payer, enabled: true,
    acceptedCapCents: 100, revision: 1,
  });

  /** Compare the current binding with the one saved when the request was issued. */
  function changedNight()
  {
    return new Date('2026-10-18T02:05:00.000Z');
  }
  const changedResult = await prepareNightlyMaintenance(options, scopeId,
    changedNightId, changedNight);
  const changedResultCheck = expect(changedResult);
  changedResultCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.BindingChanged });
}
it('checks the binding revision and later binding change separately', bindingChecks);

/** Start from revision two without relying on a role or date changed by another test. */
async function renewBinding()
{
  await append(`scope-${scopeId}`, NightExample.Bound, {
    scopeId, scopeKind: NightExample.Personal, ownerId: 'dreamer', memberId: 'dreamer',
    assistantId: 'dreamer-assistant', payingGroupId: NightExample.Payer, enabled: true,
    acceptedCapCents: 100, revision: 2,
  });
}

/** Compare the current binding with the one saved when the request was issued. */
async function changedNight()
{
  const bindingNightId = 'd'.repeat(64);
  await claimNight('2026-10-13', bindingNightId, 1);
  await renewBinding();
  const bindingResult = await prepareNightlyMaintenance(options, scopeId,
    bindingNightId, secondNight);
  const bindingResultCheck = expect(bindingResult);
  bindingResultCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.BindingChanged });
  const inputNightId = 'f'.repeat(64);
  await claimNight('2026-10-14', inputNightId, 2);
  await append(`scope-${scopeId}`, 'memory.written', factData);
  const inputResult = await prepareNightlyMaintenance(options, scopeId,
    inputNightId, thirdNight);
  const inputResultCheck = expect(inputResult);
  inputResultCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.InputChanged });
}
it('refuses a changed same-night binding and input before any call', changedNight);

/** Refuse maintenance when a selected fact was corrected or forgotten. */
async function changedFact()
{
  await renewBinding();
  const correctedNightId = '9'.repeat(64);
  await claimNight('2026-10-20', correctedNightId, 2);
  const encrypted = z.object({ ciphertext: z.string(), keyId: z.string() });
  const oldFact = encrypted.parse(factData);
  await append(`scope-${scopeId}`, DeliveryExample.Corrected, {
    scopeId, memoryId: 'fact-one', ...oldFact,
  });

  /** Read the request after a correction while the window is open. */
  function correctionNight()
  {
    return new Date('2026-10-20T02:05:00.000Z');
  }
  const correction = await prepareNightlyMaintenance(options, scopeId,
    correctedNightId, correctionNight);
  const correctionCheck = expect(correction);
  correctionCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.InputChanged });

  const forgottenNightId = '0'.repeat(64);
  await claimNight('2026-10-21', forgottenNightId, 2);
  await append(`scope-${scopeId}`, DeliveryExample.Forgotten, { scopeId, memoryId: 'fact-one' });

  /** Read the request after the fact was forgotten. */
  function forgettingNight()
  {
    return new Date('2026-10-21T02:05:00.000Z');
  }
  const forgotten = await prepareNightlyMaintenance(options, scopeId,
    forgottenNightId, forgettingNight);
  const forgottenCheck = expect(forgotten);
  forgottenCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.InputChanged });
}
it('refuses a correction or forgetting after the saved intent', changedFact);

/** Preserve a missed window and prevent two nights from occupying the same scope. */
async function timing()
{
  await renewBinding();
  const missedNightId = '1'.repeat(64);
  await claimNight('2026-10-15', missedNightId, 2);

  /** Start one minute after the allowed period has ended. */
  function afterWindow()
  {
    return new Date('2026-10-15T02:16:00.000Z');
  }
  const missed = await prepareNightlyMaintenance(options, scopeId, missedNightId, afterWindow);
  const missedCheck = expect(missed);
  missedCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.WindowMissed });
  const repeated = await prepareNightlyMaintenance(options, scopeId, missedNightId, afterWindow);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toEqual(missed);

  const occupiedNightId = '2'.repeat(64);
  await claimNight('2026-10-16', occupiedNightId, 2);
  await claimNight('2026-10-16', '3'.repeat(64), 2, NightExample.Due);

  /** Check the new intent during its original window. */
  function duringWindow()
  {
    return new Date('2026-10-16T02:05:00.000Z');
  }
  const occupied = await prepareNightlyMaintenance(options, scopeId, occupiedNightId,
    duringWindow);
  const occupiedCheck = expect(occupied);
  occupiedCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.Occupied });
}
it('saves the original window result and refuses an occupied scope', timing);

/** Withhold a new allowance while a previously prepared root remains unresolved. */
async function preparedOverlap()
{
  const candidate = await candidateNight('aa');
  const due = memoryMaintenanceRecordedDataSchema.parse(candidate.due.data);
  await append(`scope-${candidate.scopeId}`, NightExample.Recorded, {
    ...due, nightId: 'b'.repeat(64), date: '2026-10-18',
    intendedAt: '2026-10-18T02:00:00.000Z',
    selectedAt: '2026-10-18T02:01:00.000Z', action: NightExample.Prepared, reason: null,
    rootId: 'c'.repeat(64), model: BindingExample.Alternative, providerId: 'primary',
  });
  const result = await prepareNightlyMaintenance(options, candidate.scopeId,
    candidate.nightId, candidateTime);
  const resultCheck = expect(result);
  resultCheck.toMatchObject({ outcome: NightExample.Refused, reason: NightExample.Occupied });
}
it('refuses a new night while another prepared root is unresolved', preparedOverlap);
