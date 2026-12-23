import { type ComputerSummary, type TurnSummary, type ThreadSummary } from '@opencrane/auth';
import { type Binding, authorityFence } from '@opencrane/authz';
import { type EventStore, type StoredEvent } from '@opencrane/event-store';
import { messagePostedDataSchema, optionalProviderTurnBindingSchema, sessionAssistantSchema,
  sessionConfiguration, type SessionAssistant } from '@opencrane/events';
import { personalMemoryReadiness } from '@opencrane/isolation';
import { turnBudgetStop, providerTurnAdmission } from '@opencrane/models';
import { MemberAccessRefused, activeMember } from '@opencrane/people';
import { groupMembership, PayingGroupRefused } from '@opencrane/people';
import { currentMembership } from '@opencrane/people';
import { z } from 'zod';
import { creationEvent } from '../sessions/private-session.ts';
import { agentSessionData } from './agent-session.ts';
import { admitChildTurn, type ChildStartAdmission } from './children/child-turn.ts';
import type { ParticipationOptions } from '../participation/options.ts';
import type { ChatFacts } from './history/chat-summary.ts';
import { ReportRejected } from './report-rejected.ts';
import { BudgetAdmissionRejected, requireTurnMember, TurnAdmissionRejected }
  from './turn-authority.ts';
import { requireFreshPrivateThread } from './turn-threads.ts';

const bindingFields = optionalProviderTurnBindingSchema.safeExtend({
  conversationId: z.string(), turnId: z.string(), threadId: z.string().optional(),
  requesterId: z.string(), task: z.literal('chat_turn'), payingGroupId: z.string().optional(),
  messageId: z.string().optional(), rootId: z.string().optional(),
  model: z.string().optional(), sharingClass: z.literal('shared_only').optional(),
  chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef,
});

const binding = bindingFields.strip();

const sessionDetails = z.object({
  createdBy: z.string(), payingGroupId: z.string().optional(),
  contextKind: z.literal('shared_child').optional(),
});

type TurnBinding = z.infer<typeof binding>;

export type ExecutionMode = 'restricted' | 'memory_free';

export type TurnHistoryOptions = Pick<ParticipationOptions, 'store' | 'silo'>;

/** Read the saved exchange without access to the computer's credentials. */
export type TurnHistoryBinding = Pick<TurnBinding,
  'messageId' | 'rootId' | 'requesterId' | 'sharingClass'> & {
    executionMode: ExecutionMode;
  };

/** Use the original report number to distinguish renewed starts from first delivery. */
export type TurnStartReport = {
  conversationId: string;
  turnId: string;
  threadId?: string | undefined;
  replay?: boolean;
  sequence?: number;
};

/** Keep personal work in the restricted mode only while its private key directory is ready. */
export async function requiredExecutionMode(assistantKind: string, requested: unknown,
  _silo: string): Promise<ExecutionMode> {
  const input = { conversation: {}, assistantKind, requestedMode: requested, memoryEnabled: false };
  if (requested === 'memory_free' || assistantKind === 'team') {
    return sessionConfiguration(input).executionMode;
  }
  try {
    await personalMemoryReadiness();
    input.memoryEnabled = true;
  } catch {
    // Keep Memory off when its keys are missing or no longer private.
    input.memoryEnabled = false;
  }
  return sessionConfiguration(input).executionMode;
}

type TurnInput = {
  nativeTermination?: 'turn_completed' | undefined;
  executionMode?: ExecutionMode | undefined;
  messageId?: string | undefined; rootId?: string | undefined;
  senderAttemptId?: string | undefined;
  conversationId: string; turnId: string; threadId?: string | undefined;
  status: 'started' | 'completed' | 'failed'; replay?: boolean;
};

type TurnContext = {
  silo: string; computerId: string; assistantId: string; binding?: Binding;
  childStart?: (() => Promise<ChildStartAdmission>) | undefined;
  onChildStartSaved?: ((saved: StoredEvent | undefined,
    status: TurnInput['status']) => Promise<void>) | undefined;
  routineStart?: ((input: TurnInput) => Promise<{ payer: string; fresh: WriteAuthority;
    deadline: number; confirmStarted: (saved: StoredEvent | undefined) => Promise<void>;
    provider: Awaited<ReturnType<typeof providerTurnAdmission>> }>) | undefined;
};

type WriteAuthority = () => Promise<void>;

/** Read the original allowance before checking current access on a repeated turn. */
async function startAuthority(store: EventStore, context: TurnContext, conversation: ChatFacts,
  facts: ComputerFacts, data: TurnBinding, requested: unknown, mode: ExecutionMode,
  input: TurnInput) {
  const configuration = sessionConfiguration({
    conversation: agentSessionData(conversation.created), memoryEnabled: false,
  });
  if (configuration.kind === 'routine') {
    return admitRoutineTurn(context, facts, data, input);
  }
  if (context.childStart) {
    return admitChildTurn({ ...context, childStart: context.childStart },
      data, mode, requested, input);
  }
  if (input.messageId !== undefined || input.rootId !== undefined ||
      input.senderAttemptId !== undefined) throw new ReportRejected('Unexpected routine binding');
  const started = facts.turn?.firstStart;
  if (started) {
    const work = { ...data, assistantId: context.assistantId };
    const admittedAt = conversation.message!.position;
    const stop = await turnBudgetStop(store, context.silo, work, admittedAt,
      performance.now() + 10_000);
    const authority = await requireTurnMember(store, context.silo, data.requesterId);
    // Load history before the short access check, but reveal spending only to current members.
    requireNoBudgetStop(stop);
    /** Recheck access on both sides of the spending check within the original deadline. */
    async function fresh() {
      await authority();
      const currentStop = await turnBudgetStop(store, context.silo, work, admittedAt,
        authority.deadline);
      await authority();
      requireNoBudgetStop(currentStop);
    }
    return { fresh, payer: undefined, confirmBudget: fresh, deadline: undefined };
  }
  const admission = await admitTurn(store, context, conversation, facts, data, requested, mode);
  return { ...admission, deadline: undefined };
}

/** Use the authority supplied by the routine that scheduled this first start. */
async function admitRoutineTurn(context: TurnContext, facts: ComputerFacts,
  data: TurnBinding, input: TurnInput) {
  if (!context.routineStart || facts.turn?.hasStart) {
    throw new TurnAdmissionRejected('Routine start unavailable');
  }
  const admission = await context.routineStart(input);
  applyProviderChoice(data, admission.provider);
  return { ...admission, confirmBudget: admission.confirmStarted };
}

/** Keep the saved stop identifier so a caller can recover the same refusal. */
function requireNoBudgetStop(stop: string | undefined) {
  if (stop !== undefined) throw new BudgetAdmissionRejected(stop);
}

type ComputerFacts = {
  control: ComputerSummary['control'];
  lifecycle: StoredEvent | undefined;
  turn: TurnSummary | undefined;
  threads: Map<string, ThreadSummary>;
  sequence: number;
};

/** Match the assistant to the saved request before using its author as the requester. */
function requestedTurn(conversation: ChatFacts, assistantId: string) {
  const created = agentSessionData(conversation.created);
  if (created.assistantId !== assistantId || !conversation.message) {
    throw new ReportRejected('Unrequested turn');
  }
  const details = z.object({ authorId: z.string(), executionMode: z.literal('memory_free').optional() })
    .parse(conversation.message);
  const configuration = sessionConfiguration({ conversation: created, memoryEnabled: false });
  const sharingClass = configuration.sharingClass;
  return { requesterId: details.authorId, executionMode: details.executionMode, sharingClass };
}

/** Bind the first start to the ready computer and the current conversation. */
function checkStart(facts: ComputerFacts, conversation: ChatFacts, computerId: string) {
  const current = facts.lifecycle;
  const computer = z.object({ computerId: z.string() });
  if (current?.event.type !== 'computer.ready' ||
      computer.parse(current.event.data).computerId !== computerId) {
    throw new Error('Computer is not ready');
  }
  // Save a bound refusal when close cleanup ended a queued turn before its start arrived.
  if (conversation.turnEnded && !conversation.cleanupEnded) {
    throw new ReportRejected('Turn is closed');
  }
}

/** Recognise a saved refusal that closed the turn before it started. */
function isRefusedAdmission(turn: TurnSummary | undefined,
  conversation: ChatFacts, input: TurnInput) {
  return turn?.firstClose?.status === 'failed' && !turn.hasStart &&
    input.status === 'started' && !conversation.turnEnded;
}

/** Keep the assistant from starting while someone has requested control. */
function requireNoControl(facts: ComputerFacts) {
  if (facts.control) throw new TurnAdmissionRejected('Computer control is pending');
}

/** Refuse new work after closure and keep the earlier start available for termination. */
function refuseClosedConversation(turn: TurnSummary | undefined,
  conversation: ChatFacts, input: TurnInput) {
  if (input.status !== 'started' || !conversation.conversationClosed) return;
  // Keep admitted work until termination is confirmed; refusing a pass is not termination.
  if (turn?.firstStart || turn?.firstClose ||
      (conversation.turnEnded && !conversation.cleanupEnded)) {
    throw new TurnAdmissionRejected('Conversation is closed');
  }
}

/** Return the original spending refusal on a repeated request to start. */
function refuseSavedBudgetStop(turn: TurnSummary | undefined, input: TurnInput) {
  const stopId = turn?.firstClose?.budgetStopId;
  // Keep the refusal recoverable if its acknowledgement or decision save was lost.
  if (input.status === 'started' && stopId) {
    throw new BudgetAdmissionRejected(stopId);
  }
}

/** Take the payer from the saved message and keep the same choice on replay and closure. */
function turnBinding(started: StoredEvent | undefined, input: TurnInput,
  requested: ReturnType<typeof requestedTurn>, reference: string | undefined) {
  if (started) {
    const saved = binding.parse(started.event.data);
    if (saved.chatGptPlanRef !== reference) {
      throw new ReportRejected('Turn payer changed');
    }
    return saved;
  }
  const { requesterId, sharingClass } = requested;
  const fields = { ...input, requesterId, task: 'chat_turn', sharingClass };
  const data = binding.parse({ ...fields, chatGptPlanRef: reference });
  if (reference === undefined) {
    delete data.chatGptPlanRef;
  }
  return data;
}

/** Recover the original binding or check that the computer can accept a new turn. */
function decideTurn(facts: ComputerFacts, conversation: ChatFacts, input: TurnInput,
  computerId: string, requested: ReturnType<typeof requestedTurn>) {
  const turn = facts.turn;
  const closed = turn?.firstClose;
  const started = turn?.firstStart;
  refuseSavedBudgetStop(turn, input);
  refuseClosedConversation(turn, conversation, input);
  if (isRefusedAdmission(turn, conversation, input)) {
    throw new TurnAdmissionRejected('Turn admission was refused');
  }
  const recoveringClosed = input.replay && input.status === 'started' &&
    conversation.turnEnded;
  // Accept a verified duplicate without admitting a new turn after its final report.
  if (closed || recoveringClosed) {
    if (input.status === 'started' && !input.replay) throw new ReportRejected('Turn is closed');
    return;
  }
  const data = turnBinding(started, input, requested, conversation.message?.chatGptPlanRef);
  if (input.status === 'started') {
    requireNoControl(facts);
    if (!input.threadId || input.threadId !== data.threadId) {
      throw new ReportRejected('Thread mismatch');
    }
    if (started) return data;
    checkStart(facts, conversation, computerId);
  }
  return data;
}

/** Use the saved assistant kind and payer when deciding who can start work. */
async function assistantDetailsFor(store: EventStore, context: TurnContext) {
  const assistant = await creationEvent(store, context.silo,
    `assistant-${context.assistantId}`, 'assistant.created');
  return sessionAssistantSchema.parse(assistant.data);
}

/** Check membership of both teams before charging a shared turn. */
async function payingGroup(store: EventStore, context: TurnContext,
  conversation: ChatFacts, requesterId: string, details: SessionAssistant,
  defaultPayingGroupId: string | undefined) {
  const configuration = sessionConfiguration({ conversation: {}, assistantKind: details.kind,
    memoryEnabled: false });
  if (configuration.assistantPayerRequired) {
    if (!context.binding) throw new ReportRejected('IAM binding required for a new team turn');
    const group = sessionPayer(conversation, requesterId, details.payingGroupId);
    const subjects = [`member-${requesterId}`, `assistant-${context.assistantId}`,
      `team-${group}`, `team-${details.ownerId}`];
    const membership = await currentMembership(store, context.silo, requesterId,
      undefined, performance.now() + 10_000);
    const fresh = await authorityFence(store, performance.now(), subjects);
    const memberAuthority = { requiredRole: 'member' as const, fresh, membership };
    await activeMember(store, context.binding, requesterId, memberAuthority);
    for (const groupId of new Set([group, details.ownerId])) {
      await groupMembership(store, context.silo, requesterId,
        groupId, context.binding, fresh.deadline);
    }
    return { payer: group, fresh };
  }
  if (!defaultPayingGroupId) {
    throw new ReportRejected('Paying group unavailable; configure the installation default');
  }
  const fresh = await requireTurnMember(store, context.silo, requesterId);
  return { payer: defaultPayingGroupId, fresh };
}

/** Keep a private payer with the original requester and match it to the assistant. */
function sessionPayer(conversation: ChatFacts, requesterId: string,
  assistantPayer: string | undefined) {
  const created = sessionDetails.parse(conversation.created);
  if (created.contextKind !== 'shared_child' && created.createdBy !== requesterId) {
    throw new ReportRejected('Private requester mismatch');
  }
  const group = created.payingGroupId;
  if (!group) throw new ReportRejected('Paying group unavailable for shared work');
  const configuration = sessionConfiguration({ conversation: created, assistantKind: 'team',
    assistantPayingGroupId: assistantPayer, memoryEnabled: false });
  if (!configuration.payerMatchesAssistant) {
    throw new ReportRejected('Paying group does not match the assistant');
  }
  return group;
}

/** Distinguish a definitive refusal from a change that needs another access check. */
function isFinalAdmissionRefusal(error: unknown): error is Error {
  if (error instanceof TurnAdmissionRejected) return true;
  if (error instanceof MemberAccessRefused) return true;
  return error instanceof PayingGroupRefused &&
    error.message !== 'Paying group authority changed; try again';
}

/** Check the saved payer and execution mode, then provide fresh access checks for the turn. */
async function admitTurn(store: EventStore, context: TurnContext, conversation: ChatFacts,
  facts: ComputerFacts, data: TurnBinding, requested: unknown, mode: ExecutionMode) {
  const details = await assistantDetailsFor(store, context);
  const required = await requiredExecutionMode(details.kind, requested, context.silo);
  if (mode !== required) throw new TurnAdmissionRejected('Execution mode mismatch');
  const created = agentSessionData(conversation.created);
  const configuration = sessionConfiguration({ conversation: created, assistantKind: details.kind,
    assistantPayingGroupId: details.payingGroupId, requestedMode: mode,
    memoryEnabled: mode === 'restricted' });
  requireFreshPrivateThread(facts.threads, data, configuration);
  const queued = { conversationId: data.conversationId, turnId: data.turnId,
    position: conversation.message!.position,
    payingGroupId: configuration.assistantPayerRequired ? created.payingGroupId : undefined };
  // Read provider and budget history before starting the short access check.
  const admission = await providerTurnAdmission(store, context.silo,
    context.assistantId, performance.now() + 10_000, queued);
  if (data.chatGptPlanRef && (configuration.kind !== 'personal' || details.ownerId !== data.requesterId ||
      created.createdBy !== data.requesterId)) {
    throw new TurnAdmissionRejected('Personal plan unavailable for this turn');
  }
  applyProviderChoice(data, admission);
  const payer = await payingGroup(store, context, conversation, data.requesterId, details,
    admission.defaultPayingGroupId);
  requireNoBudgetStop(admission.stopId);
  const deadline = payer.fresh?.deadline ?? performance.now() + 2000;
  /** Check the provider and payer again before writing the start. */
  async function confirmAdmission() {
    const current = await providerTurnAdmission(
      store, context.silo, context.assistantId, deadline, queued);
    requireNoBudgetStop(current.stopId);
    if (current.enabled !== admission.enabled || current.draining !== admission.draining) {
      throw new TurnAdmissionRejected('Provider setup changed; try again');
    }
    await payer.fresh?.();
  }
  /** Confirm current access before disclosing a stop after the start is saved. */
  async function confirmSavedBudget() {
    const current = await providerTurnAdmission(
      store, context.silo, context.assistantId, deadline, queued);
    await payer.fresh?.();
    requireNoBudgetStop(current.stopId);
  }
  // Keep provider switch-on refusal at its existing send gate after a start was saved.
  return { payer: payer.payer, fresh: confirmAdmission, confirmBudget: confirmSavedBudget };
}

/** Respect pauses for both payers. Bind only organisation work to a managed provider. */
function applyProviderChoice(data: TurnBinding,
  admission: Awaited<ReturnType<typeof providerTurnAdmission>>) {
  if (admission.draining) {
    throw new TurnAdmissionRejected('Model work is draining; try again after the provider change');
  }
  if (!admission.enabled) {
    return;
  }
  const choice = admission.choice;
  if (!choice) {
    throw new TurnAdmissionRejected('Choose a provider and model before starting model work');
  }
  if (choice.state === 'paused') {
    throw new TurnAdmissionRejected('Model work is paused by an administrator');
  }
  if (data.chatGptPlanRef) return;
  data.providerId = choice.providerId;
  data.bindingSequence = choice.bindingSequence;
  data.model = choice.model;
}

export { binding, decideTurn, isFinalAdmissionRefusal, requestedTurn, startAuthority };
export type { ComputerFacts, TurnBinding, TurnContext, TurnInput, WriteAuthority };
