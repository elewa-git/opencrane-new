/**
 * @file Offer a member's own ChatGPT plan and tie their choice to one message.
 *
 * An offer changes when the member signs in again, picks another model or completes a first try. An
 * old offer can then no longer be confirmed.
 */
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { chatGptPlanOfferIdSchema } from '@opencrane/protocol-models-chatgpt/plan';
import type { ChatGptPlanRefusal } from '@opencrane/protocol-models-chatgpt/plan/types';
import { z } from 'zod';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { modelForTask } from '@opencrane/models-routing';
import { chatGptPlan } from '@opencrane/budgets-reservations/dispatch';
import type { credentialStore } from '@opencrane/secrets-chatgpt';
import { reportFailure, requireFresh } from './diagnostics.ts';
import { accountUsage, type UsageAccount, type UsageReader } from './usage.ts';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';

// The signed command supplies the message details. Its pass identifies the member and silo.
const confirm = z.strictObject({
  action: z.literal('confirm'),
  conversationId: chatIdSchema,
  turnId: chatIdSchema,
  model: z.literal(modelForTask('chat_turn')),
  offerId: chatGptPlanOfferIdSchema,
});
const availability = z.strictObject({ action: z.literal('availability'), model: confirm.shape.model });
/** Accept a question about the plan or a confirmed choice for one message. Reject other fields. */
export const chatGptPlanCommandSchema = z.discriminatedUnion('action', [confirm, availability]);
/** Hold either plan request after its fields have been checked. */
export type ChatGptPlanCommand = z.infer<typeof chatGptPlanCommandSchema>;

/** Bind the member's explicit choice to one model request in one private conversation. */
export interface ChatGptPlanConfirmation extends Omit<z.infer<typeof confirm>, 'action' | 'offerId'> {
  /** Require the member's explicit yes. Anything else is refused. */
  confirmed: boolean;
/** Name the installation from the member's signed pass. */
  silo: string;
/** Name the member whose plan pays, also from the signed pass. */
  memberId: string;
}

/** Identify the trial or tested offer without disclosing the consent id. */
export interface ChatGptPlanSelection extends ChatGptPlanConfirmation {
  /** Match the offer that the member saw when they chose. */
  offerId: string;
}

/** Tie the browser's choice to this member, sign-in, model and offer kind. */
function planOfferId(owner: string, consentId: string, model: string, tested: boolean) {
  return sha256HexOfJson([chatGptPlan, 'offer', owner, consentId, model, tested]);
}

/** Keep the consent id inside models. A new sign-in invalidates earlier queued choices. */
export function planReference(owner: string, consentId: string,
  turn: Pick<ChatGptPlanConfirmation, 'conversationId' | 'turnId' | 'model'>) {
  return sha256HexOfJson([chatGptPlan, owner, consentId, turn.conversationId, turn.turnId, turn.model]);
}

type PlanResultReader = (owner: string, model: string, consentId: string) =>
  { tested: boolean; refusal?: ChatGptPlanRefusal } | undefined;

/** Use the same grant and proof rules when displaying and confirming the member's offer. */
export function createPlanOffers(store: ReturnType<typeof credentialStore>, available: boolean,
  currentResult: PlanResultReader) {
  /** Reading a trial or tested offer never renews the grant. */
  async function planAvailability(owner: string, model: string,
    member: Pick<UsageAccount, 'silo' | 'memberId'>, readUsage?: UsageReader) {
    if (!available) return null;
    const grant = await store.read(owner);
    if (!grant || grant.revoked) return null;
    const result = currentResult(owner, model, grant.consentId);
    const tested = result?.tested ?? false;
    const offerId = planOfferId(owner, grant.consentId, model, tested);
    const account = grant.email ? { offerId, tested, email: grant.email } : { offerId, tested };
    const offer = result?.refusal ? { ...account, refusal: result.refusal } : account;
    if (!readUsage || grant.expiresAt <= Date.now()) return offer;
    const identity = { ...member, subject: grant.subject, consentId: grant.consentId };
    const usage = accountUsage(identity, readUsage);
    return usage ? { ...offer, usage } : offer;
  }

  /** Compare the offer and build the message reference using the same grant snapshot. */
  async function confirmPlan(owner: string, plan: ChatGptPlanConfirmation | ChatGptPlanSelection,
    fresh: () => Promise<void>) {
    if (!available || plan.confirmed !== true) throw new MemberAccessRefused();
    await requireFresh(fresh);
    let grant: Credential | undefined;
    try {
      grant = await store.read(owner);
    } catch (error) {
      reportFailure('read', error);
      throw new MemberAccessRefused('Personal plan unavailable', { cause: error });
    }
    if (!grant || grant.revoked) throw new MemberAccessRefused();
    await requireFresh(fresh);
    if ('offerId' in plan) {
      const { model } = plan;
      const tested = currentResult(owner, model, grant.consentId)?.tested ?? false;
      if (plan.offerId !== planOfferId(owner, grant.consentId, model, tested)) {
        throw new MemberAccessRefused();
      }
    }
    return planReference(owner, grant.consentId, plan);
  }

  return { planAvailability, confirmPlan };
}
