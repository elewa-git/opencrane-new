import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { tokenVerifier } from '@opencrane/auth/tokens';
import { grantStream } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { admitDescendant, descendantId } from '../src/admission/descendant-admission.ts';
import { checkNativeCall } from '../src/native-call-check.ts';
import { parseTurnToken } from '../src/admission/decision-turn-token.ts';
import { fixture } from './fixture.ts';
import { saveNativeAllowance } from './native-allowance.ts';

type Parent = { delegationId: string; turnId: string; threadId: string };
type NativeClaims = ReturnType<typeof claims>;
type Context = Awaited<ReturnType<typeof fixture>>;
/** Keep the route and access examples separate from production permission values. */
const accessExamples = {
  NoMemory: 'memory_free',
  Restricted: 'restricted',
  Shared: 'shared',
  Private: 'private',
  Group: 'group',
  Session: 'agent_session',
  SharedChild: 'shared_child',
  ExplicitChild: 'explicit_child',
  Deny: 'deny',
  Model: 'model',
  Member: 'member',
} as const;

const refusalExamples = {
  Payer: 'Paying group unavailable or spending permission refused',
  Participation: 'Shared participation refused',
  Claims: 'Descendant claim refused',
  Root: 'Root is not active',
} as const;

const changeExamples = {
  Valid: 'valid',
  RemoveParent: 'parent removal',
  CloseChild: 'child closure',
  NoClass: 'missing sharing class',
  RejoinParent: 'parent rejoin',
} as const;

const salesSubject = 'team-sales';
const disabled = 'Native delegation is disabled';
const scopes = { models: ['gpt-6.1-sol'], tools: [], resources: [], operations: [],
  destinations: [], connectionIds: [], profileIds: [] };
const root = { assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
  turnId: 'root-turn', threadId: 'root-thread', requesterId: 'alice', task: 'chat_turn',
  payingGroupId: 'personal-default', executionMode: accessExamples.NoMemory, model: 'gpt-6.1-sol',
  providerId: 'provider', bindingSequence: 1, sharingClass: undefined };
const sharedRoot = { ...root, conversationId: 'child', payingGroupId: 'sales',
  executionMode: accessExamples.Restricted, sharingClass: 'shared_only' };

type RootTurn = typeof root | typeof sharedRoot;

function child(start: RootTurn, name: string,
  parent?: Parent)
{
  const binding = { ...start, task: 'native_descendant', generation: 1,
    dataClass: start.sharingClass ? accessExamples.Shared : accessExamples.Private, scopes, rootId: 'root',
    rootTurnId: start.turnId, rootThreadId: start.threadId, delegationId: '',
    parentTurnId: parent?.turnId ?? start.turnId,
    parentThreadId: parent?.threadId ?? start.threadId,
    turnId: `turn-${name}`, threadId: `thread-${name}`, spawnItemId: `spawn-${name}`,
    ...(parent ? { parentDelegationId: parent.delegationId } : {}) };
  binding.delegationId = descendantId('test', binding);
  return binding;
}
async function admit(context: Context, binding: ReturnType<typeof child>)
{
  const claims = { jti: binding.delegationId, typ: 'descendant-admission', silo: 'test', binding };
  const signed = await context.sign(claims, 'delegation-admission');
  const verifier = tokenVerifier(context.identity.jwks, context.identity.issuer);
  await admitDescendant(context.nats.store, context.binding, verifier, signed);
}
async function admitPair(context: Context, start: RootTurn)
{
  await context.append('computer-assistant', 'computer.turn_started', start);
  await saveNativeAllowance(context, start);
  const first = child(start, 'first');
  const second = child(start, 'second', first);
  await admit(context, first);
  await admit(context, second);
  return [first, second];
}
async function sharedSetup(context: Context)
{
  const parent = { conversationId: 'parent', createdBy: 'alice', mode: accessExamples.Group,
    participantIds: ['alice', 'bob'] };
  const created = await context.append('conversation-parent', 'conversation.created', parent);
  const position = await context.nats.store.head('conversation-parent');
  const chat = { conversationId: 'child', createdBy: 'alice', mode: accessExamples.Session,
    contextKind: accessExamples.SharedChild, assistantId: 'assistant', payingGroupId: 'sales',
    initialJoins: [{ participantId: 'alice', parentJoinEventId: created.id,
      parentJoinPosition: position }],
    origin: { parentConversationId: 'parent', sourceMessageId: 'source',
      sourcePosition: position + 1, intentEventId: 'intent', intentPosition: position + 2,
      requestId: 'request', firstInputId: 'root-turn' } };
  await context.append('conversation-child', 'conversation.created', chat);
  return admitPair(context, sharedRoot);
}
function claims(context: Context, binding: ReturnType<typeof child>)
{
  const delegation = ['alice'];
  if (binding.parentDelegationId)
    delegation.push(binding.parentDelegationId);
  delegation.push(binding.delegationId);
  return { ...context.t, task: binding.task, turn: binding.turnId, thread: binding.threadId,
    conversation: binding.conversationId, sharingClass: binding.sharingClass,
    providerId: binding.providerId, bindingSequence: binding.bindingSequence, delegation };
}
async function directCheck(context: Context, fields: NativeClaims)
{
  const turn = parseTurnToken({ iat: 1, exp: 121, ...fields });
  const computer = { assistant: 'assistant', computer: 'computer', generation: 1 };
  const checked = await context.credentials.check(context.headers);
  const started = performance.now();
  const nativeTurn = {
    computer, turn, computerSequence: checked.sequence, started, deadline: started + 2000,
  };
  return checkNativeCall(context.nats.store, context.binding, nativeTurn);
}
async function checkRoutes(context: Context, fields: NativeClaims, expected: string)
{
  const position = await context.nats.store.head('budget-test');
  const check = vi.spyOn(context.actor, 'checkBudget');
  const reserve = vi.spyOn(context.actor, 'beginCall');
  const dispatch = vi.spyOn(context.actor, 'admitDispatch');
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const signed = await context.sign(fields, 'decision-service');
  const headers = { ...context.headers, 'x-turn-token': signed,
    'session-id': String(fields['thread']) };
  // Use invalid JSON to prove refusal happens before the request body is parsed.
  const options = { method: 'POST', headers, body: 'not json' };
  const schema = z.object({ error: z.string(), requestId: z.string() });
  try {
    for (const path of ['/authorize', '/authorize/mcp/fixture/installed',
      '/authorize/mcp/memory/server']) {
      const response = await fetch(`${context.options.decisionUrl}${path}`, options);
      const refusalCode = expect(response.status);
      refusalCode.toBe(403);
      const result = schema.parse(await response.json());
      const safeReason = expect(result.error);
      safeReason.toBe(expected);
      const rows = await history(context.nats.store, `decision-${result.requestId}`, 'test');
      const decisionCount = expect(rows);
      decisionCount.toHaveLength(1);
      const decisionOutcome = expect(rows[0]?.event.data);
      decisionOutcome.toMatchObject({ outcome: accessExamples.Deny });
    }
    for (const [subject] of reads.mock.calls) {
      const unrelatedStream = expect(subject).not;
      unrelatedStream.toMatch(/^(mcp|approval)-/u);
    }
    const budgetCheck = expect(check).not;
    budgetCheck.toHaveBeenCalled();
    const reservation = expect(reserve).not;
    reservation.toHaveBeenCalled();
    const dispatchAttempt = expect(dispatch).not;
    dispatchAttempt.toHaveBeenCalled();
    const budgetPosition = expect(await context.nats.store.head('budget-test'));
    budgetPosition.toBe(position);
    const reservationCount = expect(context.actor.state.reservations);
    reservationCount.toHaveLength(0);
    const dispatchCount = expect(context.actor.state.dispatches);
    dispatchCount.toHaveLength(0);
    const providerCalls = expect(context.received());
    providerCalls.toBe(0);
  } finally {
    vi.restoreAllMocks();
  }
}
async function revokedModel()
{
  const context = await fixture(2000, 20000, false, root.model);
  try {
    const children = await admitPair(context, root);
    await context.stopDispatch();
    const revoke = { resourceType: accessExamples.Model, resourceId: root.model,
      granteeId: 'alice', granteeKind: accessExamples.Member, revokedBy: 'alice' };
    const saved = await context.append(grantStream('model', root.model), 'grant.revoked', revoke);
    const permissionApplied = expect(await context.auth.applied(saved.id));
    permissionApplied.toBe(false);
    const modelStillAllowed = expect((await context.auth.use('person', 'alice', 'model', root.model)).allowed);
    modelStillAllowed.toBe(true);
    for (const binding of children) {
      const fields = claims(context, binding);
      const staleGrant = expect(directCheck(context, fields)).rejects;
      await staleGrant.toThrow(/^IAM projection behind$/u);
      await checkRoutes(context, fields, 'Request refused or decision service unavailable');
    }
  } finally {
    await context.close();
  }
}
it('refuses inherited model revocation at both depths while OpenFGA still allows', revokedModel);

async function savedPayer()
{
  const context = await fixture(2000, 20000, false, root.model);
  try {
    for (const teamId of ['sales', 'other']) {
      const team = { teamId, name: teamId, createdBy: 'alice' };
      const membership = { teamId, memberId: 'alice', addedBy: 'alice' };
      await context.append(`team-${teamId}`, 'team.created', team);
      await context.append(`team-${teamId}`, 'team.member_added', membership);
    }
    const paidRoot = { ...root, payingGroupId: 'sales' };
    const children = await admitPair(context, paidRoot);
    for (const binding of children) await checkRoutes(context, claims(context, binding), disabled);
    await context.stopDispatch();
    const removal = { teamId: 'sales', memberId: 'alice', removedBy: 'alice' };
    await context.append('team-sales', 'team.member_removed', removal);
    const savedTeamAllowed = expect((await context.auth.team('alice', 'sales')).allowed);
    savedTeamAllowed.toBe(true);
    const otherTeamAllowed = expect((await context.auth.team('alice', 'other')).allowed);
    otherTeamAllowed.toBe(true);
    const reason = refusalExamples.Payer;
    for (const binding of children) {
      const fields = claims(context, binding);
      const deniedPayer = expect(directCheck(context, fields)).rejects;
      await deniedPayer.toThrow(reason);
      await checkRoutes(context, fields, reason);
    }
  } finally {
    await context.close();
  }
}
it('checks only the saved team payer for a private child of a personal assistant', savedPayer);

async function sharedCalls(change: typeof changeExamples[keyof typeof changeExamples])
{
  const context = await fixture(2000, 20000, false, root.model, true);
  try {
    const children = await sharedSetup(context);
    await context.stopDispatch();
    for (const binding of children) await checkRoutes(context, claims(context, binding), disabled);
    if (change === changeExamples.Valid)
      return;
    if (change === changeExamples.RemoveParent || change === changeExamples.RejoinParent) {
      const removal = { conversationId: 'parent', participantId: 'alice', removedBy: 'alice' };
      await context.append('participation-parent', 'participant.removed', removal);
      if (change === changeExamples.RejoinParent) {
        const rejoin = { conversationId: 'parent', participantId: 'alice', addedBy: 'alice' };
        await context.append('participation-parent', 'participant.added', rejoin);
      }
    }
    if (change === changeExamples.CloseChild) {
      const closed = { conversationId: 'child', closedBy: 'alice' };
      await context.append('participation-child', 'conversation.closed', closed);
    }
    const canStillPost = expect((await context.auth.conversation('alice', 'child', 'post')).allowed);
    canStillPost.toBe(true);
    for (const binding of children) {
      const fields = claims(context, binding);
      if (change === changeExamples.NoClass)
        fields.sharingClass = undefined;
      let reason: string = refusalExamples.Participation;
      if (change === changeExamples.CloseChild)
        reason = refusalExamples.Root;
      if (change === changeExamples.NoClass)
        reason = refusalExamples.Claims;
      const sharedAccess = expect(directCheck(context, fields)).rejects;
      await sharedAccess.toThrow(reason);
      await checkRoutes(context, fields, 'Request refused or decision service unavailable');
    }
    if (change === changeExamples.RejoinParent) {
      const removal = { conversationId: 'child', participantId: 'alice', removedBy: 'alice',
        contextKind: accessExamples.SharedChild, reviewPosition: 1 };
      await context.append('participation-child', 'participant.removed', removal);
      const explicit = { conversationId: 'child', participantId: 'alice', addedBy: 'alice',
        contextKind: accessExamples.SharedChild, joinKind: accessExamples.ExplicitChild, reviewPosition: 1 };
      const joined = await context.append('participation-child', 'participant.added', explicit);
      await context.auth.handler.handle(joined, context.db);
      for (const binding of children) await checkRoutes(context, claims(context, binding), disabled);
    }
  } finally {
    await context.close();
  }
}
it.each(Object.values(changeExamples))(
  'checks shared chains at both depths on every route: %s', sharedCalls);

async function removedDuringAccess()
{
  const context = await fixture(2000, 20000, false, root.model, true);
  try {
    const children = await sharedSetup(context);
    await context.stopDispatch();
    const original = context.nats.store.readStream.bind(context.nats.store);
    let removed = false;
    async function* readStream(...args: Parameters<typeof original>)
    {
      yield* original(...args);
      if (args[0] === salesSubject && !removed) {
        removed = true;
        const removal = { conversationId: 'parent', participantId: 'alice', removedBy: 'alice' };
        await context.append('participation-parent', 'participant.removed', removal);
      }
    }
    const reads = vi.spyOn(context.nats.store, 'readStream');
    reads.mockImplementation(readStream);
    const fields = claims(context, children[0]!);
    const changedAccess = expect(directCheck(context, fields)).rejects;
    await changedAccess.toThrow(refusalExamples.Participation);
    const membershipRemoved = expect(removed);
    membershipRemoved.toBe(true);
    const permissionStillGranted = expect((await context.auth.conversation('alice', 'child', 'post')).allowed);
    permissionStillGranted.toBe(true);
    await checkRoutes(context, fields, 'Request refused or decision service unavailable');
  } finally {
    vi.restoreAllMocks();
    await context.close();
  }
}
it('rechecks shared participation after it changes during the access check', removedDuringAccess);
