/** @file Describe the access checks, allowance and events for a side conversation. */
import type { z } from 'zod';
import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { childRetryRequestedDataSchema }
  from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import type { childActivatedDataSchema } from '@opencrane/events-conversations-children/activation';
import type { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type { budgetRootAllowanceSetDataSchema } from '@opencrane/events-budgets/roots';
import type { BudgetActor } from '@opencrane/budgets-actor';
import type { childReviewInputSchema } from '@opencrane/protocol-conversations-children';

import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

/** Load only the services needed to verify the parent and the proposed audience. */
export type ChildRequestOptions = Pick<ChatOptions, 'store' | 'silo' | 'binding' | 'db'>;

/** Add the parent conversation and the assistant's payer to the submitted review. */
export type ChildRequestInput = z.input<typeof childReviewInputSchema> & {
  /** Identify the parent conversation that holds the source message. */
  conversationId: string;
  /** Identify the team that pays, which must match the chosen assistant. */
  payingGroupId: string;
};

/** The budget writer assigns the root id. A side conversation cannot request maintenance work. */
type ChildAllowance = Omit<z.input<typeof budgetRootAllowanceSetDataSchema>,
  'rootId' | 'maintenance' | 'preparationDigest'>;

/** Recheck access within the original deadline even if the budget writer queues this request. */
export type ChildBudget = Pick<BudgetActor, 'store' | 'silo'> & {
  /** Reserve the allowance after a last access check, or fail when the deadline passes. */
  setRootAllowance: (
    binding: ChildAllowance,
    confirmAccess: () => Promise<void>,
    deadline: number,
  ) => ReturnType<BudgetActor['setRootAllowance']>;
};

/** Match each stage to the event that records it and the data that event accepts. */
type ChildWrites = {
  'conversation.child_requested': ChildRequest;
  'conversation.created': z.output<typeof conversationCreatedDataSchema>;
  'message.posted': MessagePostedData;
  'conversation.child_activated': z.output<typeof childActivatedDataSchema>;
  'conversation.child_retry_requested': z.output<typeof childRetryRequestedDataSchema>;
};

/** Match the event name and data even when the caller has more than one choice. */
type ChildRecord = {
  [Name in keyof ChildWrites]: { type: Name; data: ChildWrites[Name] };
}[keyof ChildWrites];

/** Keep each append tied to the reviewed stream position and the original access deadline. */
export type ChildWrite = ChildRecord & {
  /** Give the event an ID that stays the same when this stage is repeated. */
  id: string;
  /** Name the parent or side conversation stream that receives the event. */
  subject: string;
  /** Give the last position the caller read. A later event there makes the write fail. */
  sequence: number;
  /** Recheck access just before saving. A missing check stops the write. */
  fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  /** Compare the saved event with this request when the usual comparison is not enough. */
  verify?: (row: StoredEvent, expected: StoredEvent['event']) => void;
  /** Replace the usual access check at the moment the event is published. */
  checkAccess?: () => Promise<void>;
};
