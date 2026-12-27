/** @file Share the member's plan operations without exposing their saved grant. */

import type { ChatGptPlanRefusal } from '@opencrane/protocol-models-chatgpt/plan/types';
import type { ChatGptCommand, ChatGptResult, ChatGptUsage } from '@opencrane/protocol-models-chatgpt';

import type { ChatGptPlanConfirmation, ChatGptPlanSelection } from '@opencrane/models-chatgpt-plan';
import type { ChatGptRenewal } from '@opencrane/models-chatgpt-sign-in/renewal';
import type { AdmitReply, ChatGptReply, PersonalReplyInput } from './responses.types.ts';

type Fresh = () => Promise<void>;

/** Check membership before acting on a personal sign-in command. */
export type ChatGptLink = (
  silo: string, memberId: string, command: ChatGptCommand, fresh: Fresh,
) => Promise<ChatGptResult>;

/** Renew the signed-in member's grant inside Models. Return no tokens. */
type ChatGptRenew = (silo: string, memberId: string, fresh: Fresh) => Promise<ChatGptRenewal>;

/** Show a plan choice only for the member and model that own this offer. */
interface PlanOffer
{
  /** Bind the offer to the consent and model that were checked. */
  offerId: string;
  /** Report whether the member has completed a trial with that choice. */
  tested: boolean;
  /** Show only a verified address when the provider included one. */
  email?: string;
  /** Explain why a checked private reply could not proceed. */
  refusal?: ChatGptPlanRefusal;
  /** Show the latest usage when a current reading is available. */
  usage?: ChatGptUsage;
}

/** Keep sign-in, renewal and the offline reply on one encrypted store. */
export interface ChatGptGrants
{
  /** Start or finish sign-in, check status or disconnect the member. */
  link: ChatGptLink;
  /** Replace a grant close to expiry after rechecking membership. */
  renew: ChatGptRenew;
  /** Return no offer for an account that cannot supply this model. */
  planAvailability: (silo: string, memberId: string, model: string) => Promise<PlanOffer | null>;
  /** Check the selected plan and return its private reference. */
  confirmPlan: (plan: ChatGptPlanSelection, fresh: Fresh) => Promise<string>;
  /** Reject an earlier choice if its account, consent or model has changed. */
  confirmSavedPlan: (plan: ChatGptPlanConfirmation, fresh: Fresh) => Promise<string>;
  /** Check access and record any required dispatch before sending a personal request. */
  reply: (silo: string, memberId: string, request: PersonalReplyInput, fresh: Fresh,
    admit?: AdmitReply) => Promise<ChatGptReply>;
}
