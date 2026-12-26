import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { sha256HexOfJson } from '@opencrane/events/digest';
import { modelForTask } from '../../selection/routing.ts';
import type { ChatGptPlanCommand, ChatGptPlanConfirmation } from './plan.ts';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { chatGptAccountSchema, chatGptResultSchema, chatGptUsageSchema,
  currentChatGptUsage,
  type ChatGptCommand, type ChatGptResult } from '@opencrane/protocol/chatgpt';
import { chatGptPlanOfferIdSchema, chatGptPlanRefusalSchema } from '@opencrane/protocol/chat';
import { z } from 'zod';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import type { PersonalPlanClientOptions } from './verification-options.types.ts';

type Member = Pick<ChatGptPlanConfirmation, 'silo' | 'memberId'>;
type PlanMessage = { conversationId: string; id: string };
const confirmation = z.strictObject({
  chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef.unwrap(),
});

/** Sign the exact command for the authenticated member, without sending a browser cookie. */
async function postCommand(service: PersonalPlanClientOptions['verification'], member: Member,
  command: ChatGptCommand | ChatGptPlanCommand): Promise<unknown> {
  if (!service?.tokens.chatGptLink) {
    return { status: 'unavailable' };
  }
  const { silo, memberId } = member;
  const capability = { silo, memberId, commandDigest: sha256HexOfJson(command) };
  const token = await service.tokens.chatGptLink(capability);
  const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
  const response = await fetch(service.gatewayCommandUrl + '/personal-plan', {
    method: 'POST', headers, body: JSON.stringify(command), redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 403) throw new MemberAccessRefused();
    throw new MemberRefusal(503, 'unavailable');
  }
  return response.json();
}

const account = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema, tested: z.boolean(), refusal: chatGptPlanRefusalSchema.optional(),
  usage: z.unknown().optional(),
});
const availability = z.strictObject({ plan: account.nullable() });

/** Ask Models whether the current account needs a test or has already completed one. */
export async function availableChatGptPlan(service: PersonalPlanClientOptions['verification'], member: Member) {
  if (!service?.tokens.chatGptLink) return null;
  const command: ChatGptPlanCommand = { action: 'availability', model: modelForTask('chat_turn') };
  const result = await postCommand(service, member, command);
  const plan = availability.parse(result).plan;
  if (!plan) return null;
  const { usage: raw, ...offer } = plan;
  const parsed = chatGptUsageSchema.safeParse(raw);
  const usage = currentChatGptUsage(parsed.data, Math.floor(Date.now() / 1000));
  const personalOffer = { ...offer, personalModel: command.model };
  return usage ? { ...personalOffer, usage } : personalOffer;
}

/** Refuse the send before saving anything if Models cannot confirm the chosen plan. */
export class PersonalPlanFailure extends Error {
  readonly reason: 'personal_plan_refused' | 'personal_plan_unavailable';

  /** Keep the cause private and distinguish lost access from a temporary failure. */
  constructor(cause: unknown) {
    super('Personal plan confirmation failed', { cause });
    this.reason = cause instanceof MemberAccessRefused
      ? 'personal_plan_refused' : 'personal_plan_unavailable';
  }
}

/** Request a reference for this one message. An account status cannot authorise a send. */
export async function confirmChatGptPlan(service: PersonalPlanClientOptions['verification'], member: Member,
  message: PlanMessage, offerId: string) {
  const command: ChatGptPlanCommand = { action: 'confirm', conversationId: message.conversationId,
    turnId: message.id, model: modelForTask('chat_turn'), offerId };
  try {
    const result = await postCommand(service, member, command);
    return confirmation.parse(result).chatGptPlanRef;
  } catch (cause) {
    throw new PersonalPlanFailure(cause);
  }
}

/** Accept a redirect only when starting sign-in. */
async function sendCommand(options: PersonalPlanClientOptions, memberId: string,
  command: ChatGptCommand): Promise<ChatGptResult> {
  const member = { silo: options.silo, memberId };
  const response = await postCommand(options.verification, member, command);
  const result = chatGptResultSchema.safeParse(response);
  if (!result.success || (result.data.status === 'redirect' && command.action !== 'start')) {
    throw new MemberRefusal(503, 'unavailable');
  }
  return result.data;
}

export { sendCommand };
