/** Bind the saved side conversation to its payer, thread and current access check. */
export type ChildStartAdmission = {
  rootId: string;
  requesterId: string;
  conversationId: string;
  turnId: string;
  threadId: string;
  computerId: string;
  assistantId: string;
  payingGroupId: string;
  model?: string | undefined;
  providerId?: string | undefined;
  bindingSequence?: number | undefined;
  deadline: number;
  fresh: () => Promise<void>;
};

/** Ask the connected Computer to confirm the saved child start. */
export type ChildTurnContext = {
  computerId: string;
  assistantId: string;
  childStart: () => Promise<ChildStartAdmission>;
};

/** Copy the admitted provider and payer onto the checked turn. */
export type ChildTurnData = {
  requesterId: string;
  conversationId: string;
  turnId: string;
  threadId?: string | undefined;
  rootId?: string | undefined;
  payingGroupId?: string | undefined;
  model?: string | undefined;
  providerId?: string | undefined;
  bindingSequence?: number | undefined;
  sharingClass?: 'shared_only' | undefined;
};

/** Refuse unrelated message or routine details on the first turn. */
export type ChildTurnInput = {
  messageId?: string | undefined;
  rootId?: string | undefined;
  senderAttemptId?: string | undefined;
};
