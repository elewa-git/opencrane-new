/** @file Check changes to the signed turn's computer, grants and conversation before admission. */
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { computerSummary } from '@opencrane/auth-computers/summary';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { closesDecisionTurn } from '@opencrane/conversations-turns';
import type { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { managedProviderCallsEnabled } from '@opencrane/models-providers-turns';
import { chatModelPolicy, decisionProvider } from '@opencrane/models-providers-policy';
import { decisionChatSummary } from '@opencrane/models-decisions-conversation/summary';
import type { ActivityReadOptions, TurnActivityRequest } from './models/turn-activity.model.ts';
import { changesDecisionActivity } from './activity-changes.logic.ts';

/** Accept a plain deadline from callers that need no other option. */
export function activityReadOptions(value: number | ActivityReadOptions): ActivityReadOptions {
  if (typeof value === 'number') return { deadline: value };
  return value;
}

/**
 * Confirm that neither the turn nor the member's access changed. Repeat until one pass finds
 * nothing new. Throw when a change ends the decision.
 */
export async function confirmDecisionAccess(
  activity: Pick<Awaited<ReturnType<typeof decisionActivity>>, 'confirm'>,
  authority: Awaited<ReturnType<typeof decisionAuthorityFence>>, needsApproval: boolean,
  refuseMemoryLoads = false) {
  while (true) {
    const activityChanged = await activity.confirm(authority.deadline, needsApproval, refuseMemoryLoads);
    const authorityChanged = await authority();
    if (!activityChanged && !authorityChanged) {
      return;
    }
    // Recheck both because access or turn state can change while harmless events are read.
    // Keep the original deadline so repeated activity cannot extend the check.
  }
}

/** Load turn history before checking for changes during the decision. */
export async function decisionActivity(store: EventStore, silo: string, assistantId: string,
  conversationId: string, turnId: string, value: number | ActivityReadOptions,
  choice?: { providerId: string; model: string }) {
  const options = activityReadOptions(value);
  const deadline = options.deadline;
  const head = await store.head(undefined, deadline);
  /** A personal turn has no managed provider binding, but a pause must still stop it. */
  async function currentMode(deadline: number) {
    if (!options.personalReply) return managedProviderCallsEnabled(store, silo, deadline);
    const policy = await chatModelPolicy(store, silo, assistantId, deadline);
    if (!policy.model) throw new Error('Chat model unavailable');
    return policy.enabled;
  }
  const managedCallsEnabled = await currentMode(deadline);
  const request = { assistantId, conversationId, turnId, head, options };
  const activity = await readTurnActivity(store, silo, request);
  const provider = choice === undefined ? undefined
    : await decisionProvider(store, silo, choice, deadline, head);
  /** Check for a pause or a change of provider mode before releasing permission to send. */
  async function confirm(deadline: number, needsApproval: boolean, refuseMemoryLoads = false) {
    const enabledNow = await currentMode(deadline);
    if (enabledNow !== managedCallsEnabled) {
      throw new Error('Provider setup changed');
    }
    const providerChanged = await provider?.confirm(deadline);
    const activityChanged = await activity.confirm(deadline, needsApproval, refuseMemoryLoads);
    return activityChanged || providerChanged === true;
  }
  const providerFacts = provider === undefined ? {} : { provider };
  return { ...activity, confirm, managedCallsEnabled, ...providerFacts };
}

/** Load the turn for a person's approval or a web request, without checking its provider. */
export async function approvalActivity(store: EventStore, silo: string, assistantId: string,
  conversationId: string, turnId: string, value: number | ActivityReadOptions) {
  const options = activityReadOptions(value);
  const deadline = options.deadline;
  const head = await store.head(undefined, deadline);
  // Check turn and control changes without tying a human decision to unrelated spending history.
  const request = { assistantId, conversationId, turnId, head, options };
  return readTurnActivity(store, silo, request);
}

/** Read the conversation and computer together, then return a check for events saved afterwards. */
async function readTurnActivity(store: EventStore, silo: string, request: TurnActivityRequest) {
  const { assistantId, conversationId, turnId, head, options } = request;
  const { deadline, conversationHistory } = options;
  const conversationSubject = `conversation-${conversationId}`;
  const computerSubject = `computer-${assistantId}`;
  /** Leave out events saved after this decision began. */
  function capturedBeforeCheck(row: StoredEvent) {
    return row.sequence <= head;
  }
  /** Copy the conversation events that this decision may use. */
  function takeConversation(rows: StoredEvent[], sequence: number) {
    const conversation = rows.filter(capturedBeforeCheck);
    return { conversation, sequence };
  }
  /** Copy only this turn and the computer's state, so later events cannot alter them. */
  function takeComputer(summary: ComputerSummary, sequence: number) {
    const turn = summary.turns.get(turnId);
    const firstClose = turn?.firstClose;
    return { sequence, control: structuredClone(summary.control), lifecycle: summary.lifecycle,
      firstStart: turn?.firstStart,
      firstClose: firstClose === undefined ? undefined : { ...firstClose } };
  }
  const conversationRequest = { conversationId, turnId, deadline, head };
  const conversationRead = conversationHistory
    ? conversationHistory(conversationRequest)
    : readStreamSummary(store, silo, conversationSubject,
      decisionChatSummary, deadline, takeConversation);
  const computerRead = readStreamSummary(store, silo, computerSubject,
    computerSummary, deadline, takeComputer);
  const [chat, computer] = await Promise.all([conversationRead, computerRead]);
  const subjectHeads = [store.head(conversationSubject, deadline, true),
    store.head(computerSubject, deadline)] as const;
  const [conversationHead, computerHead] = await Promise.all(subjectHeads);
  // Refuse saved facts beyond restored history. Keep the original shared deadline.
  if (conversationHead < chat.sequence || computerHead < computer.sequence) {
    throw new Error('Authority changed');
  }
  const conversation = chat.conversation;
  const positions = new Map<string, number>();
  const subjects = [conversationSubject, computerSubject];

/** Read the events saved since the last check. Throw when one of them ends this decision. */
  async function confirm(deadline: number, needsApproval: boolean, refuseMemoryLoads = false) {
    // Read only activity saved since the histories above. Never replay a long chat
    // inside the short access check. Keep these positions within this request only.
    let foundNewRows = false;
    for (const subject of subjects) {
      const from = (positions.get(subject) ?? head) + 1;
      const includeConversationCloses = subject === conversationSubject;
      const to = await store.head(subject, deadline, includeConversationCloses);
      if (to < from) continue;
      for await (const row of store.readStream(subject, from, deadline, includeConversationCloses)) {
        if (row.sequence > to) break;
        const changed = changesDecisionActivity(row.event, turnId, needsApproval, refuseMemoryLoads);
        if (changed) throw new Error('Authority changed');
      }
      positions.set(subject, to);
      foundNewRows = true;
    }
    return foundNewRows;
  }
  return { conversation, computer, confirm };
}

const historyWindowMs = 10_000;

/** Load managed or scheduled history before starting the short access deadline. */
export function decisionHistoryDeadline(
  managedRoute: boolean, decisionDeadline: number, scheduled = false,
)
{
  if (managedRoute || scheduled)
    return performance.now() + historyWindowMs;
  return decisionDeadline;
}

/** Refuse a turn that the conversation has already closed. */
export function requireActiveConversationTurn(conversation: StoredEvent[], turnId: string) {
  /** Recognise any event that ends this turn. */
  function closesCurrentTurn(row: StoredEvent) {
    return closesDecisionTurn(row.event, turnId);
  }
  if (conversation.some(closesCurrentTurn)) throw new Error('Turn is not active');
}
