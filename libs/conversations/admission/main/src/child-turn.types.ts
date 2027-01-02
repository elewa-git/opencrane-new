/**
 * @file Describe the saved facts that must agree before a side conversation starts its first turn.
 */
/** Bind the saved side conversation to its payer, thread and current access check. */
export type ChildStartAdmission = {
  /** Identify the allowance reserved for this side conversation. */
  rootId: string;
  /** Identify the member who asked for the side conversation. */
  requesterId: string;
  /** Identify the side conversation, not its parent. */
  conversationId: string;
  /** Identify the first message, which is also the turn. */
  turnId: string;
  /** Name the thread the server prepared for this work. */
  threadId: string;
  /** Identify the only computer that may start the turn. */
  computerId: string;
  /** Identify the assistant chosen in the request. */
  assistantId: string;
  /** Identify the team that pays for the work. */
  payingGroupId: string;
  /** Name the chosen model when managed provider calls are on. */
  model?: string | undefined;
  /** Name the provider that serves the chosen model. */
  providerId?: string | undefined;
  /** Record which saved provider choice this turn uses. */
  bindingSequence?: number | undefined;
  /** End the access check at this time. The start must be saved before it. */
  deadline: number;
  /** Check access, provider and spending again. Reject when any of them changed. */
  fresh: () => Promise<void>;
};

/** Ask the connected Computer to confirm the saved child start. */
export type ChildTurnContext = {
  /** Identify the computer asking to start the turn. */
  computerId: string;
  /** Identify the assistant that owns that computer. */
  assistantId: string;
  /** Load and check the saved request, or reject when it no longer allows a start. */
  childStart: () => Promise<ChildStartAdmission>;
};

/** Copy the admitted provider and payer onto the checked turn. */
export type ChildTurnData = {
  /** Identify the member found on the saved message. */
  requesterId: string;
  /** Identify the conversation named in the report. */
  conversationId: string;
  /** Identify the turn named in the report. */
  turnId: string;
  /** Name the reported thread, which must match the prepared one. */
  threadId?: string | undefined;
  /** Receive the allowance once the start is admitted. */
  rootId?: string | undefined;
  /** Receive the paying team once the start is admitted. */
  payingGroupId?: string | undefined;
  /** Receive the chosen model once the start is admitted. */
  model?: string | undefined;
  /** Receive the provider once the start is admitted. */
  providerId?: string | undefined;
  /** Receive the saved provider choice once the start is admitted. */
  bindingSequence?: number | undefined;
  /** Receive the limit that keeps this turn to messages everyone in the chat can see. */
  sharingClass?: 'shared_only' | undefined;
};

/** Refuse unrelated message or routine details on the first turn. */
export type ChildTurnInput = {
  /** Reject the start if this names a separate message. */
  messageId?: string | undefined;
  /** Reject the start if the computer names its own allowance. */
  rootId?: string | undefined;
  /** Reject the start if this belongs to a routine. */
  senderAttemptId?: string | undefined;
};
