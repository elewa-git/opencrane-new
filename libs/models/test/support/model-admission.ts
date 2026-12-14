import { vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz';
import { systemClock, type EventStore, type StoredEvent } from '@opencrane/event-store';
import { BudgetActor, envelope } from '../../src/actor.ts';
import { authorityFence } from '../../src/authority.ts';
import { decisionIdentity } from '../../src/decision-context.ts';
import { readDecisionGrants } from '../../src/decision-grants.ts';
import { requireRecordedActiveTurn } from '../../src/turn-binding-check.ts';

const silo = 'one';
const binding = { silo, apiUrl: 'https://permissions.example.test',
  storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW' };

/** Supply the checked turn and saved events without starting a listener or database. */
export async function sharedModelAdmission(raw: string) {
  const rows: StoredEvent[] = [];
  /** Save a validated server event at its position in this test's history. */
  function save(subject: string, type: string, payload: unknown) {
    const event = { ...envelope(silo, subject, type, payload), source: 'opencrane-server' };
    const row = { event, sequence: rows.length + 1 };
    rows.push(row);
    return row;
  }
  const parent = save('conversation-parent', 'conversation.created', {
    conversationId: 'parent', mode: 'group', createdBy: 'alice', participantIds: ['alice', 'bob'],
  });
  for (const memberId of ['alice', 'bob']) {
    const member = { memberId, email: memberId + '@example.test', displayName: memberId,
      role: 'member' };
    save('member-' + memberId, 'member.joined', member);
  }
  save('team-sales', 'team.created', { teamId: 'sales', name: 'Sales', createdBy: 'alice' });
  save('team-sales', 'team.member_added', { teamId: 'sales', memberId: 'bob', addedBy: 'alice' });
  save('assistant-helper', 'assistant.created', { assistantId: 'helper', ownerId: 'sales',
    kind: 'team', payingGroupId: 'sales' });
  const child = save('conversation-child', 'conversation.created', {
    conversationId: 'child', mode: 'agent_session', contextKind: 'shared_child', createdBy: 'bob',
    assistantId: 'helper', payingGroupId: 'sales',
    initialJoins: [{ participantId: 'bob', parentJoinEventId: parent.event.id,
      parentJoinPosition: parent.sequence }],
    origin: { parentConversationId: 'parent', sourceMessageId: 'source', sourcePosition: 2,
      intentEventId: 'intent', intentPosition: 3, requestId: 'request', firstInputId: 'turn' },
  });
  const common = { silo, assistant: 'helper', iat: 1, exp: 121 };
  const computer = { ...common, typ: 'computer', computer: 'computer', generation: 1 };
  const claims = { ...common, typ: 'turn', conversation: 'child', requester: 'bob', turn: 'turn',
    thread: 'thread', task: 'chat_turn', model: 'gpt-6.1-sol', delegation: ['bob'],
    sharingClass: 'shared_only' };
  const identity = decisionIdentity({ computer, turn: claims, sequence: 1 });
  const started = save('computer-helper', 'computer.turn_started', {
    conversationId: 'child', requesterId: 'bob', assistantId: 'helper', computerId: 'computer',
    turnId: 'turn', threadId: 'thread', task: 'chat_turn', payingGroupId: 'sales',
    executionMode: 'restricted', sharingClass: 'shared_only',
  });
  const turn = requireRecordedActiveTurn(identity.turnToken, started, undefined);
  const store = admissionStore(rows);
  const actor = new BudgetActor(store, silo);
  const permissions = allowRequester();
  const grants = await readDecisionGrants(store, silo, claims.model, performance.now() + 2000);
  const fresh = await authorityFence(store, store.clock.now());
  const request = { raw, managedRoute: false, managedCallsEnabled: false,
    conversation: [child], turn, fresh, grants };
  return { actor, binding, identity, request, permissions };
}

/** Serve the same per-subject positions to history and access checks. */
function admissionStore(rows: StoredEvent[]) {
  function head(subject?: string) {
    const last = rows.findLast(row => !subject || row.event.subject === subject);
    return Promise.resolve(last?.sequence ?? 0);
  }
  async function* readStream(subject: string, from = 1, _deadline?: number,
    _closes?: boolean, through = Infinity) {
    for (const row of rows) {
      if (row.event.subject === subject && row.sequence >= from && row.sequence <= through) {
        yield row;
      }
    }
  }
  const reader = { head, readStream, clock: systemClock } satisfies
    Pick<EventStore, 'head' | 'readStream' | 'clock'>;
  return reader as EventStore;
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
