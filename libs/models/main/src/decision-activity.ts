/** @file Check changes to the signed turn's computer, grants and conversation before admission. */

import { memoryContextRecordedDataSchema } from '@opencrane/events-memory-context';
import { FileEventType } from '@opencrane/events-files/names';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { computerSummary, type ComputerSummary } from '@opencrane/auth-computers/summary';
import { closesDecisionTurn, turnIdSchema } from '@opencrane/conversations-turns';
import { invalidatesApproval } from '@opencrane/tools-approval-withdrawal/invalidation';
import { outputReportTypes, type decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { managedProviderCallsEnabled } from '@opencrane/models-providers-turns';
import { chatModelPolicy, decisionProvider } from './admission/providers/decision-provider.ts';
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';
import { decisionChatSummary } from '@opencrane/models-decisions-conversation/summary';

export type ActivityReadOptions = { deadline: number; personalReply?: boolean;
  conversationHistory?: DecisionConversationReader | undefined };

export type TurnActivityRequest = { assistantId: string; conversationId: string; turnId: string;
  head: number; options: ActivityReadOptions };

export function activityReadOptions(value: number | ActivityReadOptions): ActivityReadOptions {
  if (typeof value === 'number') return { deadline: value };
  return value;
}

const harmlessConversationTypes = [
  FileEventType.Uploaded,
  FileEventType.Rejected,
  FileEventType.Delivered,
  'message.posted',
  'agent.turn_started',
  ...outputReportTypes,
];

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

export async function approvalActivity(store: EventStore, silo: string, assistantId: string,
  conversationId: string, turnId: string, value: number | ActivityReadOptions) {
  const options = activityReadOptions(value);
  const deadline = options.deadline;
  const head = await store.head(undefined, deadline);
  // Check turn and control changes without tying a human decision to unrelated spending history.
  const request = { assistantId, conversationId, turnId, head, options };
  return readTurnActivity(store, silo, request);
}

async function readTurnActivity(store: EventStore, silo: string, request: TurnActivityRequest) {
  const { assistantId, conversationId, turnId, head, options } = request;
  const { deadline, conversationHistory } = options;
  const conversationSubject = `conversation-${conversationId}`;
  const computerSubject = `computer-${assistantId}`;
  function capturedBeforeCheck(row: StoredEvent) {
    return row.sequence <= head;
  }
  function takeConversation(rows: StoredEvent[], sequence: number) {
    const conversation = rows.filter(capturedBeforeCheck);
    return { conversation, sequence };
  }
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

const memoryAction = memoryContextRecordedDataSchema.shape.action;
const memoryTurn = turnIdSchema.extend({
  // A pass that forbids new loads still checks this turn when the action is missing.
  action: memoryAction.optional().catch(undefined),
});

/** Never coerce another turn's identifier into a match. */
function savedTurnId(event: EventEnvelope)
{
  const turn = readEventFields(event, turnIdSchema);
  return turn.data?.turnId;
}

/** Refuse old passes when a recall adds references after their history was read. */
function memoryChanged(event: EventEnvelope, turnId: string, refuseMemoryLoads: boolean)
{
  const saved = readEventFields(event, memoryTurn);
  if (!saved.success)
    return false;
  const { action } = saved.data;
  const terminal = action === memoryAction.enum.invalidated || action === memoryAction.enum.ended;
  return (terminal || refuseMemoryLoads) && saved.data.turnId === turnId;
}

/** Stop a decision when a later event invalidates the facts checked for this turn. */
export function changesDecisionActivity(event: EventEnvelope, turnId: string, needsApproval: boolean,
  refuseMemoryLoads = false)
{
  if (event.subject.startsWith('computer-'))
  {
    const turnActivity = ['computer.turn_started', 'computer.turn_closed'].includes(event.type);
    return !turnActivity || savedTurnId(event) === turnId;
  }
  if (event.subject.startsWith('participation-'))
    return event.type === 'conversation.closed';
  if (needsApproval && invalidatesApproval(event, turnId))
    return true;
  if (closesDecisionTurn(event, turnId))
    return true;
  if (event.type === 'agent.memory_context_recorded')
    return memoryChanged(event, turnId, refuseMemoryLoads);
  if (harmlessConversationTypes.includes(event.type))
    return false;
  const olderTurnEnded = [
    'agent.turn_completed', 'agent.turn_failed', 'agent.turn_stop_requested',
  ].includes(event.type);
  return !olderTurnEnded;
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

/** Find the original message in the history already loaded for this turn. */
export function queuedMessage(conversation: StoredEvent[], turn: StoredEvent)
{
  const turnId = savedTurnId(turn.event);

  /** Match this turn in the conversation already read before checking access. */
  function requestedTurn(row: StoredEvent)
  {
    return row.event.type === 'message.posted' && row.event.id === turnId;
  }
  return conversation.find(requestedTurn);
}

/** Use the original message position for spending stops. Older turns may have no message. */
export function queuedPosition(conversation: StoredEvent[], turn: StoredEvent) {
  const queued = queuedMessage(conversation, turn);
  return queued?.sequence ?? turn.sequence;
}

export function requireActiveConversationTurn(conversation: StoredEvent[], turnId: string) {
  function closesCurrentTurn(row: StoredEvent) {
    return closesDecisionTurn(row.event, turnId);
  }
  if (conversation.some(closesCurrentTurn)) throw new Error('Turn is not active');
}
