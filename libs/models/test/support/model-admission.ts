import { vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz';
import { EventStore, serverEvent, systemClock, type AppendCommand, type AppendResult,
  type StoredEvent } from '@opencrane/event-store';
import { parseEventByType } from '@opencrane/events';
import { BudgetActor } from '../../src/actor.ts';
import { decisionAuthorityFence } from '../../src/authority.ts';
import { confirmDecisionAccess, decisionActivity } from '../../src/decision-activity.ts';
import { decisionIdentity } from '../../src/decision-context.ts';
import { readDecisionGrants } from '../../src/decision-grants.ts';
import { requireCurrentComputer, requireRecordedActiveTurn } from '../../src/turn-binding-check.ts';

const silo = 'one';
const binding = { silo, apiUrl: 'https://permissions.example.test',
  storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW' };

export interface AdmissionScenario {
  privateChat?: boolean;
  parent?: 'missing' | 'direct';
  creatorRemoved?: boolean;
  omitSharingClass?: boolean;
  change?: 'Stop' | 'model revocation';
}

/** Supply the checked turn and saved events without starting a listener or database. */
export async function modelAdmissionFixture(raw: string, scenario: AdmissionScenario = {}) {
  const rows: StoredEvent[] = [];
  /** Save a validated server event at its position in this test's history. */
  function save(subject: string, type: string, data: unknown, memberId = 'bob') {
    const sequence = rows.length + 1;
    const id = 'event-' + sequence;
    const principal = { kind: 'human' as const, id: memberId };
    const saved = serverEvent({ id, commandId: id, silo, subject, type, principal, data });
    const parsed = parseEventByType(saved);
    if (!parsed.success) throw new Error('Invalid fixture event ' + type);
    const row = { event: parsed.event, sequence };
    rows.push(row);
    return row;
  }
  for (const memberId of ['alice', 'bob']) {
    const member = { memberId, email: memberId + '@example.test', displayName: memberId,
      role: 'member' };
    save('member-' + memberId, 'member.joined', member);
  }
  save('team-sales', 'team.created', { teamId: 'sales', name: 'Sales', createdBy: 'alice' });
  save('team-sales', 'team.member_added', { teamId: 'sales', memberId: 'bob', addedBy: 'alice' });
  const assistant = scenario.privateChat ? { ownerId: 'bob', kind: 'personal' }
    : { ownerId: 'sales', kind: 'team', payingGroupId: 'sales' };
  save('assistant-helper', 'assistant.created', { assistantId: 'helper', ...assistant });
  const conversationId = scenario.privateChat ? 'private' : 'child';
  const chat = { conversationId, mode: 'agent_session', createdBy: 'bob', assistantId: 'helper' };
  const shared = scenario.privateChat ? {} : sharedOrigin(save, scenario.parent);
  save('conversation-' + conversationId, 'conversation.created', { ...chat, ...shared });
  if (scenario.creatorRemoved) {
    save('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'admin' });
  }
  const ready = save('computer-helper', 'computer.ready',
    { assistantId: 'helper', computerId: 'computer', generation: 1 });
  const sharing = scenario.privateChat || scenario.omitSharingClass ? {} : { sharingClass: 'shared_only' };
  const common = { silo, assistant: 'helper', iat: 1, exp: 121 };
  const computer = { ...common, typ: 'computer', computer: 'computer', generation: 1 };
  const claims = { ...common, typ: 'turn', conversation: conversationId, requester: 'bob',
    turn: 'turn', thread: 'thread', task: 'chat_turn', model: 'gpt-6.1-sol',
    delegation: ['bob'], ...sharing };
  const identity = decisionIdentity({ computer, turn: claims, sequence: ready.sequence });
  save('computer-helper', 'computer.turn_started', {
    conversationId, requesterId: 'bob', assistantId: 'helper', computerId: 'computer',
    turnId: 'turn', threadId: 'thread', task: 'chat_turn', payingGroupId: 'sales',
    executionMode: 'restricted', ...sharing,
  });
  /** Change the saved facts while the actor is waiting for a write to finish. */
  function afterWrite(type: string) {
    if (scenario.change === 'Stop' && type === 'decision.recorded') {
      save('conversation-' + conversationId, 'agent.turn_stop_requested',
        { conversationId, turnId: claims.turn, requestedBy: claims.requester });
    }
    if (scenario.change === 'model revocation' && type === 'budget.call_dispatch_admitted') {
      save(grants.subject, 'grant.revoked', { resourceType: 'model', resourceId: claims.model,
        granteeKind: 'member', granteeId: claims.requester, revokedBy: 'admin' }, 'admin');
    }
  }
  const store = admissionStore(rows, afterWrite);
  const actor = new BudgetActor(store, silo);
  const permissions = allowRequester();
  const started = store.clock.now();
  const activity = await decisionActivity(store, silo, claims.assistant, conversationId,
    claims.turn, started + 2000);
  const { conversation, managedCallsEnabled } = activity;
  requireCurrentComputer(activity.computer.lifecycle, ready.sequence);
  const turn = requireRecordedActiveTurn(identity.turnToken, activity.computer.firstStart,
    activity.computer.firstClose);
  const grants = await readDecisionGrants(store, silo, claims.model, started + 2000);
  const authority = await decisionAuthorityFence(store, started, [],
    claims.requester, claims.assistant, grants);
  /** Use the gateway's turn and access checks so Stop still applies during a write. */
  function confirm() {
    return confirmDecisionAccess(activity, authority, false, true);
  }
  const fresh = Object.assign(confirm, authority);
  const request = { raw, managedRoute: false, managedCallsEnabled, conversation, turn, fresh, grants };
  return { actor, binding, identity, request, permissions };
}

/** Keep the group creator distinct from the person who requested the side chat. */
function sharedOrigin(save: (subject: string, type: string, data: unknown, member?: string) => StoredEvent,
  parent: AdmissionScenario['parent']) {
  const parentId = parent === 'missing' ? 'other' : 'parent';
  const group = save('conversation-' + parentId, 'conversation.created', {
    conversationId: parentId, mode: parent === 'direct' ? 'direct' : 'group', createdBy: 'alice',
    participantIds: ['alice', 'bob'],
  }, 'alice');
  const source = save('conversation-parent', 'message.posted', { conversationId: 'parent',
    authorId: 'bob', authorKind: 'human', utterance: 'Please help', contentType: 'text' });
  const initialJoins = [{ participantId: 'bob', parentJoinEventId: group.event.id,
    parentJoinPosition: group.sequence }];
  const input = { sourceMessageId: source.event.id, sourcePosition: source.sequence,
    requestId: 'request', firstInputId: 'turn' };
  const intent = save('conversation-parent', 'conversation.child_requested', { ...input,
    conversationId: 'parent', childConversationId: 'child', createdBy: 'bob', assistantId: 'helper',
    payingGroupId: 'sales', allowanceBoundCents: 1000, initialJoins });
  const origin = { ...input, parentConversationId: 'parent', intentEventId: intent.event.id,
    intentPosition: intent.sequence };
  return { contextKind: 'shared_child', payingGroupId: 'sales', origin, initialJoins };
}

/** Serve the same per-subject positions to history and access checks. */
function admissionStore(rows: StoredEvent[], afterWrite: (type: string) => void) {
  /** Read the latest saved position in a stream or the whole log. */
  function head(subject?: string) {
    for (let index = rows.length - 1; index >= 0; index--) {
      const row = rows[index]!;
      if (!subject || row.event.subject === subject) return Promise.resolve(row.sequence);
    }
    return Promise.resolve(0);
  }
  /** Read only the requested range, stopping at the position captured on entry. */
  async function* readStream(subject: string, from = 1, _deadline?: number,
    _closes?: boolean, through = Infinity) {
    const limit = Math.min(through, await head(subject));
    for (const row of rows) {
      if (row.event.subject === subject && row.sequence >= from && row.sequence <= limit) {
        yield row;
      }
    }
  }
  /** Keep the actor's conditional writes so a new actor can replay the same log. */
  async function append(command: AppendCommand): Promise<AppendResult> {
    const parsed = parseEventByType(command.event);
    if (!parsed.success) throw new Error('Invalid model event');
    const { event } = parsed;
    await command.checkAccess?.();
    if (await head(event.subject) !== command.expectedSequence) return { status: 'conflict' };
    const sequence = rows.length + 1;
    rows.push({ sequence, event });
    afterWrite(event.type);
    return { status: 'appended', sequence, outcome: { kind: 'appended' } };
  }
  const store = vi.mockObject(EventStore.prototype);
  return Object.assign(store, { head, readStream, append, clock: systemClock });
}

/** Stand in for the permission service while retaining the model decision's access checks. */
function allowRequester() {
  const auth = memberAuthorisation(binding);
  const allowed = { allowed: true, status: 'ok' } as const;
  vi.spyOn(auth, 'check').mockResolvedValue(allowed);
  vi.spyOn(auth, 'checkApplied').mockResolvedValue(allowed);
  vi.spyOn(auth, 'applied').mockResolvedValue(true);
  vi.spyOn(auth, 'actsFor').mockResolvedValue(allowed);
  vi.spyOn(auth, 'conversation').mockResolvedValue(allowed);
  vi.spyOn(auth, 'team').mockResolvedValue(allowed);
  return vi.spyOn(auth, 'use').mockResolvedValue(allowed);
}
