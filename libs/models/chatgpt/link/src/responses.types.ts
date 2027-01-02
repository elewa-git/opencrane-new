/** @file Bind a personal reply to the approved turn and keep the provider request private. */

import type { z } from 'zod';

import type { chatGptPlanRefusalSchema } from '@opencrane/protocol-models-chatgpt/plan';

import type { AnswerField } from '@opencrane/models-requests/values';
import type { LocalCall, ModelRequest } from '@opencrane/models-requests/types';
import type { manageUsageUrl } from '@opencrane/models-chatgpt-sign-in/provider';
import type { ChatGptRenewal } from '@opencrane/models-chatgpt-sign-in/renewal';

/** Only the trusted provider inside Models receives the authenticated request. */
export type ChatGptResponses = (request: Request) => Promise<Response>;

/** Check the copied turn request or the supplied JSON before looking up the personal grant. */
export type PersonalReplyInput = ModelRequest | z.core.util.JSONType;

/** Keep the original approval, deadline and receipt with one personal model turn. */
export type AdmitReply = {
  /** Check the original access deadline with the clock that set it. */
  isExpired: () => boolean;
  /** Recheck membership before storing a rotated token. */
  confirmRotation: () => Promise<void>;
  /** Record dispatch before sending and return the writer for authorised tool requests. */
  admit: (bodyDigest: string) => Promise<(calls: LocalCall[]) => Promise<void>>;
  /** Match the selected private conversation. */
  conversationId: string;
  /** Prevent approval from carrying over to a later message. */
  turnId: string;
  /** Bind a saved selection to this consent and model when a reference is present. */
  reference: string | undefined;
};

/** Compare only the kind and name when matching an offered tool within its namespace. */
export type OfferedTool = Pick<NonNullable<ModelRequest['tools']>[number], 'type' | 'name'>;

type LimitReached = typeof chatGptPlanRefusalSchema.shape.reason.enum.usage_limit;
type OtherRefusal =
  | typeof chatGptPlanRefusalSchema.shape.reason.enum.rate_limited
  | typeof chatGptPlanRefusalSchema.shape.reason.enum.usage_unavailable
  | typeof chatGptPlanRefusalSchema.shape.reason.enum.uncertain;

/** Offer the provider's usage page only for a confirmed personal plan limit. */
export type UsageRefusal =
  | {
    /** The provider confirmed that the plan reached its usage limit. */
    status: LimitReached;
    /** Use only the fixed address owned by the provider integration. */
    manageUsageUrl: typeof manageUsageUrl;
  }
  | {
    /** Distinguish a busy service, unreadable usage and an uncertain dispatch. */
    status: OtherRefusal;
  };

/** Release the completed answer after checking the model and all returned tool requests. */
export type CompletedReply = {
  /** The stream ended with confirmation from the requested model. */
  status: typeof AnswerField.Completed;
  /** Use the collected text, which may be empty when the model requested tools. */
  text: string;
  /** Keep checked local calls until the approved model step records them. */
  calls?: LocalCall[];
};

/** Keep a refusal separate from a completed answer even after dispatch. */
export type ProviderReply = CompletedReply | UsageRefusal;

/** Return only safe outcomes to the requesting turn, without grant details or expiry. */
export type ChatGptReply = Exclude<ChatGptRenewal, {
  /** Keep the renewed expiry inside Models. */
  expiresAt: number;
}> | ProviderReply;
