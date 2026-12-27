/** @file Describe the conversation and Computer facts required to admit a turn. */
import type { z } from 'zod';
import type {
  ComputerSummary, TurnSummary, ThreadSummary,
} from '@opencrane/auth-computers/models/computer-summary';
import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import type { SessionConfiguration } from '@opencrane/events-conversations-session/types';
import type { providerTurnAdmission } from '@opencrane/models-providers-turns';

import type { ParticipationOptions } from '@opencrane/people-groups/options';
import type { binding } from './admission.schema.ts';
import type { ChildStartAdmission } from './child-turn.types.ts';

/** Keep the fields checked by the stored turn validator. */
export type TurnBinding = z.infer<typeof binding>;

/** A message can opt out of Memory. Admission selects the actual execution mode. */
export type RequestedMode = MessagePostedData['executionMode'];
/** Name the mode chosen for the turn, which decides whether it may use private memory. */
export type ExecutionMode = SessionConfiguration['executionMode'];

/** Read saved history without the permission service or the read tables. */
export type TurnHistoryOptions = Pick<ParticipationOptions, 'store' | 'silo'>;

/** Read the saved exchange without access to the computer's credentials. */
export type TurnHistoryBinding = Pick<
  TurnBinding, 'messageId' | 'rootId' | 'requesterId' | 'sharingClass'
> & {
  /** Choose whether the saved exchange may include private context. */
  executionMode: ExecutionMode;
};

/** Use the original report number to distinguish renewed starts from first delivery. */
export type TurnStartReport = {
  /** Identify the conversation that contains the turn. */
  conversationId: string;
  /** Identify the turn being started. */
  turnId: string;
  /** Name the computer's thread, when the report includes one. */
  threadId?: string | undefined;
  /** Show that the computer is sending an earlier report again. */
  replay?: boolean;
  /** Give the computer's number for this report. A resent report keeps its number. */
  sequence?: number;
};

/** Describe the transition reported by a Computer. */
export type TurnInput = {
  /** Show that the assistant itself reported the end of its turn. */
  nativeTermination?: 'turn_completed' | undefined;
  /** Give the mode the computer used, checked against the mode this turn requires. */
  executionMode?: ExecutionMode | undefined;
  /** Name the saved routine message. Ordinary turns must leave this out. */
  messageId?: string | undefined;
  /** Name the allowance that pays for a routine. Ordinary turns must leave this out. */
  rootId?: string | undefined;
  /** Name the routine's delivery attempt. Ordinary turns must leave this out. */
  senderAttemptId?: string | undefined;
  /** Identify the conversation that asked for the turn. */
  conversationId: string;
  /** Identify the turn whose state changed. */
  turnId: string;
  /** Name the thread that ran the turn. A start without its matching thread is refused. */
  threadId?: string | undefined;
  /** Open the turn once or record its final outcome. */
  status: typeof TurnStatus[keyof typeof TurnStatus];
  /** Show that this is a repeated report, so a turn that has already closed is not an error. */
  replay?: boolean;
};

/** Keep the selected provider with the checks that protect a scheduled turn. */
type RoutineAdmission = {
  payer: string;
  fresh: WriteAuthority;
  deadline: number;
  confirmStarted: (saved: StoredEvent | undefined) => Promise<void>;
  provider: Awaited<ReturnType<typeof providerTurnAdmission>>;
};

/** Notify the side conversation after saving its start or refusal. */
type ConfirmChildStart = (
  saved: StoredEvent | undefined,
  status: TurnInput['status'],
) => Promise<void>;

/** Scope the start checks and callbacks to the connected Computer. */
export type TurnContext = {
  /** Limit every read and write to this silo. */
  silo: string;
  /** Identify the connected computer that sent the report. */
  computerId: string;
  /** Identify the assistant that owns the computer. */
  assistantId: string;
  /** Reach the permission service. A new turn for a team assistant is refused without it. */
  binding?: Binding;
  /** Check the saved request when this turn begins a side conversation. */
  childStart?: (() => Promise<ChildStartAdmission>) | undefined;
  /** Tell the side conversation once its start or refusal has been saved. */
  onChildStartSaved?: ConfirmChildStart | undefined;
  /** Check the schedule and payer when this turn runs a routine. */
  routineStart?: ((input: TurnInput) => Promise<RoutineAdmission>) | undefined;
};

/** Recheck permission immediately before the conditional append. */
export type WriteAuthority = () => Promise<void>;

/** Keep the state used to admit a turn at the original Computer position. */
export type ComputerFacts = {
  /** Show whether someone has asked to take control, which blocks new turns. */
  control: ComputerSummary['control'];
  /** Give the computer's latest status event. A new turn needs a ready computer. */
  lifecycle: StoredEvent | undefined;
  /** Give what is already saved about this turn, if anything. */
  turn: TurnSummary | undefined;
  /** Find which people, conversations and turns have used each thread. */
  threads: Map<string, ThreadSummary>;
  /** Give the position that the next computer event must follow. */
  sequence: number;
};
