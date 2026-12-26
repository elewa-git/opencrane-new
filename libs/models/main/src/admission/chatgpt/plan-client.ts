/** @file Sign a member’s personal plan commands and validate Agent Gateway replies for Server. */

import { z } from 'zod';

import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import { chatGptPlanOfferIdSchema, chatGptPlanRefusalSchema } from '@opencrane/protocol/chat';
import {
  chatGptAccountSchema, chatGptResultSchema, chatGptUsageSchema, currentChatGptUsage,
  type ChatGptCommand, type ChatGptResult,
} from '@opencrane/protocol/chatgpt';

import { chatTask, modelForTask } from '../../selection/routing.ts';
import { personalPlanPath } from './personal-plan-path.ts';
import type { ChatGptPlanCommand, ChatGptPlanConfirmation } from './plan.ts';
import type { PersonalPlanClientOptions } from './verification-options.types.ts';

type Member = Pick<ChatGptPlanConfirmation, 'silo' | 'memberId'>;
type PlanMessage = { conversationId: string; id: string };
type Verification = PersonalPlanClientOptions['verification'];

/** Keep each request inside the time allowed for account checks and signing in. */
const commandTimeoutMs = 15_000;
const millisecondsPerSecond = 1_000;
const forbiddenStatus = 403;
const unavailableStatus = 503;

/** Only a sign-in request may return a redirect. Offers and confirmations have separate replies. */
const PlanAction = {
  /** Ask for the provider's sign-in link. */
  SignIn: 'start',
  /** Read the current offer without charging the member. */
  Availability: 'availability',
  /** Bind the selected offer to a single message before saving it. */
  Confirm: 'confirm',
} as const satisfies Record<string, ChatGptCommand['action'] | ChatGptPlanCommand['action']>;
/** A response with a link to the provider must match the original sign-in action. */
const signInRedirect = 'redirect' satisfies ChatGptResult['status'];

/** Distinguish lost permission from temporary failures without exposing provider details. */
const PlanFailure = {
  /** Access changed before the member's plan could be confirmed. */
  Refused: 'personal_plan_refused',
  /** The selected offer could not be checked. Do not send the message. */
  Unavailable: 'personal_plan_unavailable',
} as const;

const confirmation = z.strictObject({
  chatGptPlanRef: messagePostedDataSchema.shape.chatGptPlanRef.unwrap(),
});

// A missing or invalid usage reading can never invalidate an otherwise verified offer.
const optionalUsage = chatGptUsageSchema.optional();
const account = chatGptAccountSchema.extend({
  offerId: chatGptPlanOfferIdSchema,
  tested: z.boolean(),
  refusal: chatGptPlanRefusalSchema.optional(),
  usage: optionalUsage.catch(undefined),
});
const availability = z.strictObject({ plan: account.nullable() });
type PlanReply = ChatGptResult | z.infer<typeof availability> | z.infer<typeof confirmation>;

/** Sign the member’s exact command and check the reply without sending a browser cookie. */
async function postCommand<Reply extends PlanReply>(
  service: Verification, member: Member, command: ChatGptCommand | ChatGptPlanCommand,
  schema: z.ZodType<Reply>,
): Promise<z.ZodSafeParseResult<Reply>>
{
  if (!service?.tokens.chatGptLink) {
    const unavailable = { status: MemberAccessStatus.Unavailable };
    return schema.safeParse(unavailable);
  }
  const { silo, memberId } = member;
  const capability = { silo, memberId, commandDigest: sha256HexOfJson(command) };
  const token = await service.tokens.chatGptLink(capability);
  const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
  const request: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(command),
    redirect: 'error',
    signal: AbortSignal.timeout(commandTimeoutMs),
  };
  const response = await fetch(service.gatewayCommandUrl + personalPlanPath, request);
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === forbiddenStatus)
      throw new MemberAccessRefused();
    throw new MemberRefusal(unavailableStatus, MemberAccessStatus.Unavailable);
  }
  return schema.safeParse(await response.json());
}

/** Ask Agent Gateway whether the current account still needs a test reply. */
export async function availableChatGptPlan(service: Verification, member: Member)
{
  if (!service?.tokens.chatGptLink)
    return null;
  const command: ChatGptPlanCommand = {
    action: PlanAction.Availability, model: modelForTask(chatTask),
  };
  const reply = await postCommand(service, member, command, availability);
  if (!reply.success)
    throw reply.error;
  const plan = reply.data.plan;
  if (!plan)
    return null;
  const { usage: reading, ...offer } = plan;
  const nowSeconds = Math.floor(Date.now() / millisecondsPerSecond);
  const usage = currentChatGptUsage(reading, nowSeconds);
  const personalOffer = { ...offer, personalModel: command.model };
  return usage ? { ...personalOffer, usage } : personalOffer;
}

/** Block the send before saving the message when the selected plan cannot be confirmed. */
export class PersonalPlanFailure extends Error
{
  /** Let Server distinguish a permission refusal from an unavailable plan. */
  readonly reason: typeof PlanFailure[keyof typeof PlanFailure];

  /** Keep the original cause private even when a failed request rejects with a non-error value. */
  constructor(failure: Error | ErrorOptions)
  {
    const options = failure instanceof Error ? { cause: failure } : failure;
    super('Personal plan confirmation failed', options);
    this.reason = this.cause instanceof MemberAccessRefused
      ? PlanFailure.Refused
      : PlanFailure.Unavailable;
  }
}

/** Request a reference for one message. An account status alone cannot authorise a send. */
export async function confirmChatGptPlan(
  service: Verification, member: Member, message: PlanMessage, offerId: string,
): Promise<string>
{
  const command: ChatGptPlanCommand = {
    action: PlanAction.Confirm,
    conversationId: message.conversationId,
    turnId: message.id,
    model: modelForTask(chatTask),
    offerId,
  };
  try {
    const reply = await postCommand(service, member, command, confirmation);
    if (!reply.success)
      throw reply.error;
    return reply.data.chatGptPlanRef;
  } catch (cause) {
    const options: ErrorOptions = { cause };
    throw new PersonalPlanFailure(options);
  }
}

/** Return only a validated account result and accept a redirect only when starting sign-in. */
export async function sendCommand(
  options: PersonalPlanClientOptions, memberId: string, command: ChatGptCommand,
): Promise<ChatGptResult>
{
  const member = { silo: options.silo, memberId };
  const reply = await postCommand(options.verification, member, command, chatGptResultSchema);
  if (!reply.success ||
    (reply.data.status === signInRedirect && command.action !== PlanAction.SignIn))
    throw new MemberRefusal(unavailableStatus, MemberAccessStatus.Unavailable);
  return reply.data;
}
