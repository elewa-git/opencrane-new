import { z } from 'zod';
import { chatContextSchema, chatFeedSchema, type ChatContext } from '@opencrane/protocol';
import { retryRead } from '../core/read-retry';
import type { PendingChatMessage } from './conversations-data';

const identitySchema = z.object({
  authenticated: z.boolean(), user: z.object({ name: z.string().optional() }).nullable(),
});

type ChatIdentity = { context: ChatContext; displayName: string };

export async function readChatIdentity(): Promise<ChatIdentity> {
  const context = chatContextSchema.parse(await requestChat('/api/chat'));
  const identity = identitySchema.parse(await requestChat('/auth/me'));
  const name = identity.authenticated ? identity.user?.name?.trim() : undefined;
  return { context, displayName: name || 'You' };
}

export class ReadFailure extends Error {
  readonly status: number;
  constructor(status: number, options?: ErrorOptions) {
    super('Chat request failed', options);
    this.status = status;
  }
}

class MessageUnconfirmed extends Error {}
export class MessageRefused extends Error {
  readonly reason: z.infer<typeof messageRefusalSchema>['reason'];

  /** Distinguish a refused message from an uncertain send or a loss of chat access. */
  constructor(reason: MessageRefused['reason']) {
    super(reason);
    this.reason = reason;
  }
}

type SendFailure = 'unsent' | 'unknown' | undefined;

/** Queue only messages whose original command can still be checked or retried. */
export function failedChatSend(error: unknown, previous: SendFailure): SendFailure {
  if (error instanceof MessageRefused) return undefined;
  if (error instanceof MessageUnconfirmed) return 'unknown';
  return previous ?? 'unsent';
}

/** Give the workspace a safe message without exposing the server's response. */
export function chatFailureMessage(error: unknown, pending: boolean): string {
  if (error instanceof MessageRefused) return error.reason;
  if (pending) {
    return '↻ Offline or unavailable — message queued on this page. Retry to send it once.';
  }
  return '× Could not load the conversation. Retry when the connection returns.';
}

const messageRefusalSchema = z.strictObject({
  status: z.literal('refused'), reason: z.enum(['welcome_required', 'personal_plan_refused']),
});

/** Only a message sent on a personal plan can receive a recoverable plan refusal. */
async function checkMessageRefusal(response: Response, personalPlan: boolean): Promise<void> {
  const planRefusal = personalPlan && response.status === 403;
  if (response.status !== 409 && !planRefusal) return;
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    throw new ReadFailure(response.status, { cause });
  }
  const refusal = messageRefusalSchema.safeParse(body);
  const expected = planRefusal ? 'personal_plan_refused' : 'welcome_required';
  if (refusal.success && refusal.data.reason === expected) {
    throw new MessageRefused(expected);
  }
}

export function isChatAccessFailure(error: unknown): boolean {
  return error instanceof ReadFailure && (error.status === 401 || error.status === 403);
}

function chatReply(response: Response): Promise<unknown> {
  if (response.status !== 200) {
    throw new ReadFailure(response.status);
  }
  return response.json() as Promise<unknown>;
}

/** Check refusals before retrying a competing append with its original command id. */
export async function requestChat(
  path: string, body?: unknown, personalPlan = false,
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const options: RequestInit = { signal: AbortSignal.timeout(15_000) };
    if (body) {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options);
    await checkMessageRefusal(response, personalPlan);
    if (body && response.status === 409 && attempt < 2) continue;
    return chatReply(response);
  }
}

/** Read a bounded history page that confirms access to the requested conversation. */
export async function readChatTail(conversationId: string, limit: number) {
  const path = `/api/conversations/${conversationId}/messages?tail=${limit}`;
  return chatFeedSchema.parse(await requestChat(path));
}

export async function savedChatChange(
  command: { id: string; conversationId: string }, waitUntil?: AbortSignal,
): Promise<boolean> {
  const path = `/api/conversations/${command.conversationId}/changes/${command.id}`;
  function readStatus(signal: AbortSignal): Promise<Response> {
    return fetch(path, { signal });
  }
  try {
    const response = waitUntil
      ? await retryRead(readStatus, waitUntil, {
        attempts: 5, delayMs: 250, shouldRetry: changeStatusPending,
      })
      : await readStatus(AbortSignal.timeout(15_000));
    const result = await chatReply(response);
    const receipt = z.object({ status: z.literal('appended'),
      commandId: z.string() }).parse(result);
    return receipt.commandId === command.id;
  } catch (error) {
    if (error instanceof ReadFailure && error.status === 404) return false;
    throw error;
  }
}

function changeStatusPending(response: Response): boolean {
  return [404, 425, 503].includes(response.status);
}

/** Check for a saved message only when the server might have accepted the send. */
export async function sendChatMessage(command: PendingChatMessage): Promise<void> {
  const { conversationId, ...body } = command;
  try {
    await requestChat(`/api/conversations/${conversationId}/messages`, body, body.useChatGptPlan);
  } catch (sendError) {
    if (sendError instanceof MessageRefused) throw sendError;
    // These replies prove the send was refused before it could be saved.
    if (sendError instanceof ReadFailure && [400, 401, 403, 409, 425].includes(sendError.status)) {
      throw sendError;
    }
    let recorded;
    try {
      // A proxy can lose the reply while the original request is still finishing.
      recorded = await savedChatChange(command, AbortSignal.timeout(2_500));
    } catch (statusError) {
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
