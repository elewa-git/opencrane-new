/** @file Describe the conversation and Computer facts required to admit a turn. */
import type { z } from 'zod';
import type { ComputerSummary, TurnSummary, ThreadSummary } from '@opencrane/auth/computer-summary';
import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import type { SessionConfiguration } from '@opencrane/events/session-configuration/types';
import type { providerTurnAdmission } from '@opencrane/models/provider-turns';

import type { ParticipationOptions } from '@opencrane/people/group-options';
import type { binding } from './admission.schema.ts';
import type { ChildStartAdmission } from './children/child-turn.types.ts';

/** Keep the fields checked by the stored turn validator. */
export type TurnBinding = z.infer<typeof binding>;

/** A message can opt out of Memory. Admission selects the actual execution mode. */
export type RequestedMode = MessagePostedData['executionMode'];
export type ExecutionMode = SessionConfiguration['executionMode'];

export type TurnHistoryOptions = Pick<ParticipationOptions, 'store' | 'silo'>;

/** Read the saved exchange without access to the computer's credentials. */
export type TurnHistoryBinding = Pick<
  TurnBinding, 'messageId' | 'rootId' | 'requesterId' | 'sharingClass'
> & {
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

/** Describe the transition reported by a Computer. */
export type TurnInput = {
  nativeTermination?: 'turn_completed' | undefined;
  executionMode?: ExecutionMode | undefined;
  messageId?: string | undefined;
  rootId?: string | undefined;
  senderAttemptId?: string | undefined;
  conversationId: string;
  turnId: string;
  threadId?: string | undefined;
  /** Open the turn once or record its final outcome. */
  status: typeof TurnStatus[keyof typeof TurnStatus];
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
  silo: string;
  computerId: string;
  assistantId: string;
  binding?: Binding;
  childStart?: (() => Promise<ChildStartAdmission>) | undefined;
  onChildStartSaved?: ConfirmChildStart | undefined;
  routineStart?: ((input: TurnInput) => Promise<RoutineAdmission>) | undefined;
};

/** Recheck permission immediately before the conditional append. */
export type WriteAuthority = () => Promise<void>;

/** Keep the state used to admit a turn at the original Computer position. */
export type ComputerFacts = {
  control: ComputerSummary['control'];
  lifecycle: StoredEvent | undefined;
  turn: TurnSummary | undefined;
  threads: Map<string, ThreadSummary>;
  sequence: number;
};
