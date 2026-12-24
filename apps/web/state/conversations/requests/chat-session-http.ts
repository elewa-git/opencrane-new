import { z } from 'zod';

import {
  chatContextSchema, chatFeedSchema, chatMessageRefusalSchema,
  savedChatMessageSchema, type ChatContext,
} from '@opencrane/protocol';
import { appendReceiptSchema } from '@opencrane/protocol/append-receipt';
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';

import { retryRead } from '../../connection/reads/read-retry';
import { ChatSendFailure, type ChatCommand, type SendFailure } from './chat-session-http.types';
import type { PendingChatMessage } from './pending-message.types';

type ChatIdentity = { context: ChatContext; displayName: string };

/** Use the signed-in display name when chat has a readable session and a name. */
export async function readChatIdentity(): Promise<ChatIdentity> {
  const context = await requestChat('/api/chat', chatContextSchema);
  const identity = await requestChat('/auth/me', sessionIdentitySchema);
  const name = identity.authenticated ? identity.user?.name?.trim() : undefined;
  return { context, displayName: name || 'You' };
}

export class ReadFailure extends Error {
  readonly status: number;
  /** Keep the response status so each reader can recognise a loss of access. */
  constructor(status: number, options?: ErrorOptions) {
    super('Chat request failed', options);
    this.status = status;
  }
}

/** Keep browser error details private. Report invalid rejections through the validator. */
function _unexpectedFailure(context: z.core.$ZodCatchCtx): Error
{
  if (typeof context.input === 'string' || typeof context.input === 'object')
    return new Error('Chat request failed', { cause: context.input });
  return new Error('Chat request failed', { cause: context.error });
}

/** Preserve recognised failures so access denials and uncertain writes stay distinct. */
export const chatError = z.instanceof(Error).catch(_unexpectedFailure);

class MessageUnconfirmed extends Error {}
export class MessageRefused extends Error {
  readonly reason: z.infer<typeof chatMessageRefusalSchema>['reason'];

  /** Distinguish a refused message from an uncertain send or a loss of chat access. */
  constructor(reason: MessageRefused['reason']) {
    super(reason);
    this.reason = reason;
  }
}

/** Queue only messages whose original command can still be checked or retried. */
export function failedChatSend(error: Error, previous: SendFailure): SendFailure {
  if (error instanceof MessageRefused) return undefined;
  if (error instanceof MessageUnconfirmed) return ChatSendFailure.Unconfirmed;
  return previous ?? ChatSendFailure.Unsent;
}

/** Give the workspace a safe message without exposing the server's response. */
export function chatFailureMessage(error: Error, pending: boolean): string {
  if (error instanceof MessageRefused) return error.reason;
  if (pending) {
    return '↻ Offline or unavailable — message queued on this page. Retry to send it once.';
  }
  return '× Could not load the conversation. Retry when the connection returns.';
}

/** Only a message sent on a personal plan can receive a recoverable plan refusal. */
async function checkMessageRefusal(response: Response, personalPlan: boolean): Promise<void> {
  const planRefusal = personalPlan && response.status === 403;
  if (response.status !== 409 && !planRefusal) return;
  let refusal: ReturnType<typeof chatMessageRefusalSchema.safeParse>;
  try {
    refusal = chatMessageRefusalSchema.safeParse(await response.json());
  } catch (cause) {
    throw new ReadFailure(response.status, { cause: chatError.parse(cause) });
  }
  const expected = planRefusal ? 'personal_plan_refused' : 'welcome_required';
  if (refusal.success && refusal.data.reason === expected) {
    throw new MessageRefused(expected);
  }
}

/** Only a lost session or a denied permission requires clearing the workspace. */
export function isChatAccessFailure(error: Error): boolean {
  return error instanceof ReadFailure && (error.status === 401 || error.status === 403);
}

/** Return only the fields checked by this operation's Protocol validator. */
async function _chatReply<T>(response: Response, validator: z.ZodType<T>): Promise<T>
{
  if (response.status !== 200)
    throw new ReadFailure(response.status);
  return validator.parse(await response.json());
}

/** Reuse the original command id after a conflict and check refusals first. */
export async function requestChat<T>(
  path: string, validator: z.ZodType<T>, body?: ChatCommand, personalPlan = false,
): Promise<T>
{
  for (let attempt = 0; ; attempt++)
  {
    const options: RequestInit = { signal: AbortSignal.timeout(15_000) };
    if (body)
    {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options);
    await checkMessageRefusal(response, personalPlan);
    if (body && response.status === 409 && attempt < 2)
      continue;
    return _chatReply(response, validator);
  }
}

/** A successful write needs a saved sequence even when the screen discards the receipt. */
export async function postChat(path: string, body: ChatCommand, personalPlan = false): Promise<void>
{
  await requestChat(path, appendReceiptSchema, body, personalPlan);
}

/** Read a bounded history page that confirms access to the requested conversation. */
export async function readChatTail(conversationId: string, limit: number) {
  const path = `/api/conversations/${conversationId}/messages?tail=${limit}`;
  return requestChat(path, chatFeedSchema);
}

/** Look up the original command without sending another message. */
export async function savedChatChange(
  command: { id: string; conversationId: string }, waitUntil?: AbortSignal,
): Promise<boolean> {
  const path = `/api/conversations/${command.conversationId}/changes/${command.id}`;
  /** Use the caller’s signal so the status check cannot outlive the recovery window. */
  function readStatus(signal: AbortSignal): Promise<Response> {
    return fetch(path, { signal });
  }
  try {
    const response = waitUntil
      ? await retryRead(readStatus, waitUntil, {
        attempts: 5, delayMs: 250, shouldRetry: changeStatusPending,
      })
      : await readStatus(AbortSignal.timeout(15_000));
    const receipt = await _chatReply(response, savedChatMessageSchema);
    return receipt.commandId === command.id;
  } catch (error) {
    if (error instanceof ReadFailure && error.status === 404) return false;
    throw error;
  }
}

/** Retry a status lookup only while the saved change might still appear. */
function changeStatusPending(response: Response): boolean {
  return [404, 425, 503].includes(response.status);
}

/** Check for a saved message only when the server might have accepted the send. */
export async function sendChatMessage(command: PendingChatMessage): Promise<void> {
  const { conversationId, ...body } = command;
  try {
    await postChat(`/api/conversations/${conversationId}/messages`, body, body.useChatGptPlan);
  } catch (rejection) {
    const sendError = chatError.parse(rejection);
    if (sendError instanceof MessageRefused) throw sendError;
    // These replies prove the send was refused before it could be saved.
    if (sendError instanceof ReadFailure && [400, 401, 403, 409, 425].includes(sendError.status)) {
      throw sendError;
    }
    let recorded: boolean;
    try {
      // A proxy can lose the reply while the original request is still finishing.
      recorded = await savedChatChange(command, AbortSignal.timeout(2_500));
    } catch (failure) {
      const statusError = chatError.parse(failure);
      if (isChatAccessFailure(statusError)) {
        throw statusError;
      }
      const cause = new AggregateError([sendError, statusError]);
      throw new MessageUnconfirmed('Could not confirm the message', { cause });
    }
    if (!recorded) {
      throw new MessageUnconfirmed('Could not confirm the message', { cause: sendError });
    }
  }
}
