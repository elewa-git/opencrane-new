import type { z } from 'zod';
import type {
  ChildRequest, MessagePostedData, budgetRootAllowanceSetDataSchema, childActivatedDataSchema,
  childRetryRequestedDataSchema, conversationCreatedDataSchema,
} from '@opencrane/events';
import type { BudgetActor } from '@opencrane/models';
import type { childReviewInputSchema } from '@opencrane/protocol';

import type { ChatOptions } from '../../participation/options.ts';

/** Load only the services needed to verify the parent and the proposed audience. */
export type ChildRequestOptions = Pick<ChatOptions, 'store' | 'silo' | 'binding' | 'db'>;

/** Add the parent conversation and the assistant's payer to the submitted review. */
export type ChildRequestInput = z.input<typeof childReviewInputSchema> & {
  conversationId: string;
  payingGroupId: string;
};

/** The budget writer assigns the root id. A side conversation cannot request maintenance work. */
type ChildAllowance = Omit<z.input<typeof budgetRootAllowanceSetDataSchema>,
  'rootId' | 'maintenance' | 'preparationDigest'>;

/** Recheck access within the original deadline even if the budget writer queues this request. */
export type ChildBudget = Pick<BudgetActor, 'store' | 'silo'> & {
  setRootAllowance: (
    binding: ChildAllowance,
    confirmAccess: () => Promise<void>,
    deadline: number,
  ) => ReturnType<BudgetActor['setRootAllowance']>;
};

/** Match each stage to the event that records it and the data that event accepts. */
export type ChildWrites = {
  'conversation.child_requested': ChildRequest;
  'conversation.created': z.output<typeof conversationCreatedDataSchema>;
  'message.posted': MessagePostedData;
  'conversation.child_activated': z.output<typeof childActivatedDataSchema>;
  'conversation.child_retry_requested': z.output<typeof childRetryRequestedDataSchema>;
};
