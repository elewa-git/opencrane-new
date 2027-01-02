import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz/members';
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { readDecisionGrants } from '@opencrane/authz-grants/decisions';
import { EventStore } from '@opencrane/event-store/jetstream';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { systemClock } from '@opencrane/event-store-nats-connection/clock';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { parseEventByType } from '@opencrane/events/parse';
import { BudgetActor } from '@opencrane/budgets-actor';
import { envelope } from '@opencrane/event-store/model-event';
import { grantModelCall } from '@opencrane/models-decisions-retries';
import {
  confirmDecisionAccess,
  decisionActivity,
  requireActiveConversationTurn,
} from '@opencrane/models-decisions-activity';
import { queuedPosition } from '@opencrane/models-decisions-activity/queued-message';
import {
  decisionIdentity,
  type DecisionIdentity,
} from '@opencrane/models-decisions-model-admission/decision-identity';
import { modelAdmission } from '@opencrane/models-decisions-model-admission/model-admission';
import { modelPermission } from '@opencrane/models-providers-policy';
import { providerSecretRef } from '@opencrane/models-providers-registry';
import { requireCurrentComputer, requireRecordedActiveTurn } from '@opencrane/authz-turns/binding';

const silo = 'one';
const model = 'gpt-6.1-sol';
const providerId = 'primary';
const keyCommand = 'save-key';
export const managedKeyReference = providerSecretRef(silo, providerId, keyCommand);
const binding = { silo, apiUrl: 'https://permissions.example.test',
  storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV', authorizationModelId: '01ARZ3NDEKTSV4RRFFQ69G5FAW' };

type SaveEvent = (subject: string, type: string, data: EventPayload, member?: string,
  commandId?: string) => StoredEvent;

export interface AdmissionScenario {
  privateChat?: boolean;
  managed?: boolean;
  parent?: 'missing' | 'direct';
  creatorRemoved?: boolean;
  omitSharingClass?: boolean;
  change?: 'Stop' | 'model revocation';
  afterDispatch?: () => Promise<void>;
}

/** Share the member and team setup without assuming that a computer has started work. */
function admissionHistory() {
  const rows: StoredEvent[] = [];
  /** Save a validated server event at its position in this test's history. */
  function save(subject: string, type: string, data: EventPayload, memberId = 'bob', commandId?: string) {
    const sequence = rows.length + 1;
    const id = 'event-' + sequence;
    const principal = { kind: 'human' as const, id: memberId };
    const saved = serverEvent({ id, commandId: commandId ?? id, silo, subject, type, principal, data });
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
  return { rows, save };
}

/** Leave both computers ready for the server to admit the first real message. */
export function privateChatHistory(managedModel?: string) {
  const { rows, save } = admissionHistory();
  const choice = managedModel && managedChoice(save, managedModel);
  /** Pause the default after the member has already received a turn pass. */
  function pauseChat() {
    if (!choice) throw new Error('No managed chat binding');
    const { bindingSequence, model } = choice;
    save('provider-' + providerId, 'provider.model_binding_set', {
      providerId, revision: 3, changedBy: 'admin', kind: 'silo_default', dependantId: silo,
      task: 'chat_turn', model, state: 'paused', expectedProviderSequence: bindingSequence,
      previousBindingSequence: bindingSequence,
    }, 'admin');
  }
  const alice = openChat(save, 'alice', { privateChat: true });
  const bob = openChat(save, 'bob', { privateChat: true });
  const store = admissionStore(rows);
  const permissions = allowRequester();
  return { store, binding, alice, bob, permissions, pauseChat };
}

/** Supply the checked turn and saved events without starting a listener or database. */
export async function modelAdmissionFixture(raw: string, scenario: AdmissionScenario = {}) {
  const { rows, save } = admissionHistory();
  const { startTurn: startBobTurn } = openChat(save, 'bob', scenario);
  const identity = startBobTurn('turn');
  const claims = identity.turnToken;
  if (scenario.creatorRemoved) {
    save('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'admin' });
  }
  /** Change the saved facts while the actor is waiting for a write to finish. */
  async function afterWrite(type: string) {
    if (scenario.change === 'Stop' && type === 'decision.recorded') {
      const conversationId = claims.conversation;
      save('conversation-' + conversationId, 'agent.turn_stop_requested',
        { conversationId, turnId: claims.turn, requestedBy: claims.requester });
    }
    if (type !== 'budget.call_dispatch_admitted') return;
    if (scenario.change === 'model revocation') {
      save(request.grants.subject, 'grant.revoked', { resourceType: 'model', resourceId: claims.model,
        granteeKind: 'member', granteeId: claims.requester, revokedBy: 'admin' }, 'admin');
    }
    await scenario.afterDispatch?.();
  }
  const budgetTime = new Date();
  /** Keep settlement and the next call in the same UTC month. */
  function now() {
    return budgetTime;
  }
  const store = admissionStore(rows, afterWrite);
  const actor = new BudgetActor(store, silo, now);
  const permissions = allowRequester();
  const { request } = await checkedRequest(store, identity, raw);
  /** Check Bob's original turn again without plan consent, or start a new turn in his chat. */
  function prepareBobCall(current: BudgetActor, newTurnId?: string) {
    const caller = newTurnId === undefined ? identity : startBobTurn(newTurnId);
    return prepareOrganisationTurn(current, caller, raw);
  }
  /** Use the same log and spending limits for a member without plan consent. */
  function openAliceChat() {
    const { startTurn } = openChat(save, 'alice', { privateChat: true });
    /** Start a fresh turn so the next spending decision cannot reuse the previous permit. */
    return function startAliceTurn(turnId: string) {
      return prepareOrganisationTurn(actor, startTurn(turnId), raw);
    };
  }
  return { actor, binding, identity, request, permissions, openAliceChat, prepareBobCall };
}

/** Use the saved default's actual position when binding the turn to a managed provider. */
function managedChoice(save: SaveEvent, selectedModel = model) {
  const subject = 'provider-' + providerId;
  const provider = { providerId, revision: 3, changedBy: 'admin' };
  save('budget-' + silo, 'budget.ceiling_set', { scope: 'global', setBy: 'installation',
    defaultPayingGroupId: 'sales', dailyCeilingCents: 2000, ceilingCents: 20000 }, 'admin');
  save(subject, 'provider.created', { ...provider, revision: 1, provider: 'openai',
    name: 'Primary' }, 'admin');
  save(subject, 'provider.key_saved', { ...provider, revision: 2,
    secretRef: managedKeyReference }, 'admin', keyCommand);
  const models = selectedModel === model ? [model] : [model, selectedModel];
  const selected = save(subject, 'provider.models_selected', { ...provider, models }, 'admin');
  const choice = save(subject, 'provider.model_binding_set', { ...provider,
    kind: 'silo_default', dependantId: silo, task: 'chat_turn', model: selectedModel, state: 'active',
    expectedProviderSequence: selected.sequence, previousBindingSequence: 0 }, 'admin');
  save('budget-' + silo, 'provider.managed_calls_enabled', { ...provider,
    expectedProviderSequence: choice.sequence }, 'admin');
  return { providerId, bindingSequence: choice.sequence, model: selectedModel };
}

/** Give each member a separate chat, assistant and computer in the same installation. */
function openChat(save: SaveEvent, requesterId: 'alice' | 'bob', scenario: AdmissionScenario) {
  const choice = scenario.managed ? managedChoice(save) : {};
  const prefix = requesterId === 'alice' ? 'alice-' : '';
  const assistantId = prefix + 'helper';
  const computerId = prefix + 'computer';
  const threadId = prefix + 'thread';
  const conversationId = scenario.privateChat ? prefix + 'private' : 'child';
  const assistant = scenario.privateChat ? { ownerId: requesterId, kind: 'personal' }
    : { ownerId: 'sales', kind: 'team', payingGroupId: 'sales' };
  save('assistant-' + assistantId, 'assistant.created', { assistantId, ...assistant }, requesterId);
  const chat = { conversationId, mode: 'agent_session', createdBy: requesterId, assistantId };
  const shared = scenario.privateChat ? {} : sharedOrigin(save, scenario.parent);
  save('conversation-' + conversationId, 'conversation.created', { ...chat, ...shared }, requesterId);
  const subject = 'computer-' + assistantId;
  const tokenId = 'token:' + computerId;
  save(subject, 'computer.claimed', { assistantId, computerId, tokenId, generation: 1 }, requesterId);
  const ready = save(subject, 'computer.ready', { assistantId, computerId, generation: 1 }, requesterId);
  const sharing = scenario.privateChat || scenario.omitSharingClass ? {} : { sharingClass: 'shared_only' };
  const common = { silo, assistant: assistantId, iat: 1, exp: 121 };
  const computer = { ...common, typ: 'computer', computer: computerId, generation: 1 };
  /** Save the start that the gateway checks against the computer and turn claims. */
  function startTurn(turnId: string) {
    const turn = { ...common, ...choice, typ: 'turn', conversation: conversationId, requester: requesterId,
      turn: turnId, thread: threadId, task: 'chat_turn', model,
      delegation: [requesterId], ...sharing };
    save(subject, 'computer.turn_started', { conversationId, requesterId, assistantId, computerId,
      turnId, threadId, task: 'chat_turn', payingGroupId: 'sales', executionMode: 'restricted',
      ...choice, ...sharing }, requesterId);
    return decisionIdentity({ computer, turn, sequence: ready.sequence });
  }
  return { assistantId, computerId, conversationId, threadId, requesterId, startTurn };
}

/** Check the recorded computer and turn afresh for each caller, whatever the payer. */
async function checkedRequest(store: EventStore, identity: DecisionIdentity, raw: string) {
  const claims = identity.turnToken;
  const started = store.clock.now();
  const activity = await decisionActivity(store, silo, claims.assistant, claims.conversation,
    claims.turn, started + 2000);
  const { conversation, managedCallsEnabled } = activity;
  requireActiveConversationTurn(conversation, claims.turn);
  requireCurrentComputer(activity.computer.lifecycle, identity.liveSequence);
  const turn = requireRecordedActiveTurn(claims, activity.computer.firstStart,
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
  return { request, activity };
}

/** Expose the checked call before the gateway requests permission to spend. */
async function prepareOrganisationTurn(actor: BudgetActor, identity: DecisionIdentity, raw: string) {
  const { request, activity } = await checkedRequest(actor.store, identity, raw);
  const admission = await modelAdmission(actor, binding, identity, request);
  if (admission.payer !== 'organisation') throw new Error('Expected an organisation call');
  const { call } = admission;
  const { fresh, conversation, turn } = request;
  const { modelCall } = await modelPermission(call, randomUUID(), identity.turnToken, activity,
    fresh.deadline);
  /** Link the decision to the reservation before dispatch, as the gateway does. */
  async function allow(permitId: string, requestId: string) {
    const { requesterId, assistantId, conversationId, turnId, contextDigest } = call;
    const details = { requestId, permitId, requesterId, assistantId, conversationId, turnId,
      contextDigest, route: 'model', outcome: 'allow', reason: 'model_allowed' };
    const event = envelope(silo, 'decision-' + requestId, 'decision.recorded', details);
    const saved = await actor.store.append({ event, expectedSequence: 0, historyChecked: true });
    if (saved.status !== 'appended') throw new Error('Could not save the paid decision');
    return event.id;
  }
  /** Let the budget actor decide whether this call can go ahead. */
  function grant() {
    const admittedAt = queuedPosition(conversation, turn);
    return grantModelCall(actor, modelCall, raw, fresh, admittedAt, allow);
  }
  return { modelCall, fresh, grant };
}

/** Keep the group creator distinct from the person who requested the side chat. */
function sharedOrigin(save: SaveEvent, parent: AdmissionScenario['parent']) {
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
function admissionStore(rows: StoredEvent[], afterWrite?: (type: string) => Promise<void>) {
  /** Include the provider category used when selecting the assistant's current chat model. */
  function matches(subject: string, row: StoredEvent) {
    if (subject === 'provider-*') return row.event.subject.startsWith('provider-');
    return row.event.subject === subject;
  }
  /** Read the latest saved position in a stream or the whole log. */
  function head(subject?: string) {
    for (let index = rows.length - 1; index >= 0; index--) {
      const row = rows[index]!;
      if (!subject || matches(subject, row)) return Promise.resolve(row.sequence);
    }
    return Promise.resolve(0);
  }
  /** Read only the requested range, stopping at the position captured on entry. */
  async function* readStream(subject: string, from = 1, _deadline?: number,
    _closes?: boolean, through = Infinity) {
    const limit = Math.min(through, await head(subject));
    for (const row of rows) {
      if (matches(subject, row) && row.sequence >= from && row.sequence <= limit) {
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
    await afterWrite?.(event.type);
    return { status: 'appended', sequence, outcome: { kind: 'appended' } };
  }
  const store = vi.mockObject(EventStore.prototype);
  /** Serve the exact saved event requested by catalogue and Memory checks. */
  function readEvent(sequence: number, deadline = Infinity) {
    const row = rows[sequence - 1];
    if (!row || systemClock.now() >= deadline) {
      return Promise.reject(new Error('Fixture event unavailable'));
    }
    return Promise.resolve(row);
  }
  return Object.assign(store, { head, readEvent, readStream, append, clock: systemClock });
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
