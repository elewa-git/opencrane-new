/**
 * @file
 * Read a streamed plan reply and keep it private until it is complete.
 *
 * A partial answer, an unexpected model or text that contains the member's sign-in is refused.
 */
import { z } from 'zod';

import { messageJsonSchema } from '@opencrane/protocol-json';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';
import { readResponseText } from '@opencrane/secrets-replies';
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets-redaction';
import { localCall, ToolKind } from '@opencrane/models-requests';
import type { LocalCall } from '@opencrane/models-requests/types';
import { AnswerField, ResponseEvent } from '@opencrane/models-requests/values';

import type { CompletedReply } from './responses.types.ts';

const maximumReplyBytes = 1_048_576;

const dataPrefix = 'data:';

const noText = '';

const completedStatus = z.literal(AnswerField.Completed);

const completedResponse = z.object({ status: completedStatus, model: z.string() });

const intermediate = [
  ResponseEvent.Created, ResponseEvent.ItemAdded,
  ResponseEvent.FunctionDelta, ResponseEvent.FunctionDone,
  ResponseEvent.CustomDelta, ResponseEvent.CustomDone,
] as const;

/** Let the event require the field so a missing item keeps its original validation error. */
const suppliedItem = messageJsonSchema.optional();

const requiredItem = suppliedItem.nonoptional();

const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal(ResponseEvent.TextDelta), delta: z.string() }),
  z.object({ type: z.literal(ResponseEvent.Completed), response: completedResponse }),
  z.object({ type: z.literal(ResponseEvent.ItemDone), item: requiredItem }),
  z.object({ type: z.enum(intermediate) }),
]);

/** Join data lines within one server-sent event and ignore comments and empty frames. */
function readEvent(frame: string)
{
  const data: string[] = [];
  const lines = frame.split(/\r?\n/u);
  for (const line of lines) {
    if (line.startsWith(dataPrefix))
      data.push(line.slice(dataPrefix.length));
  }
  if (data.length === 0)
    return undefined;
  const json = data.join('\n');
  return event.parse(JSON.parse(json));
}

const outputFields = z.object({ type: z.string(), status: completedStatus.optional() });

const outputItem = outputFields.catchall(messageJsonSchema);

/** Accept only completed local tool requests, without granting access to the tool itself. */
function collectCall(value: z.core.util.JSONType, calls: LocalCall[])
{
  const { status, ...item } = outputItem.parse(value);
  if (item.type === AnswerField.Message || item.type === AnswerField.Reasoning)
    return;
  const call = localCall.parse(item);
  if (!call.call_id || !call.name)
    throw new Error('Missing tool identity');
  calls.push(call);
}

/** Keep text and local calls inside Models until the requested model confirms completion. */
function completedReply(stream: string, model: string): CompletedReply
{
  const frames = stream.split(/\r?\n\r?\n/u);
  const tail = frames.pop();
  if (tail?.trim())
    throw new Error('Unfinished personal reply event');
  const parts: string[] = [];
  const calls: LocalCall[] = [];
  let completed = false;
  for (const frame of frames) {
    const item = readEvent(frame);
    if (!item)
      continue;
    if (completed)
      throw new Error('Unexpected event after completion');
    if (item.type === ResponseEvent.TextDelta)
      parts.push(item.delta);
    if (item.type === ResponseEvent.ItemDone)
      collectCall(item.item, calls);
    if (item.type === ResponseEvent.Completed) {
      if (item.response.model !== model)
        throw new Error('Unexpected personal model');
      completed = true;
    }
  }
  const text = parts.join('');
  if (!completed || (!text.trim() && !calls.length))
    throw new Error('Personal reply incomplete');
  if (!calls.length)
    return { status: AnswerField.Completed, text };
  return { status: AnswerField.Completed, text, calls };
}

/** Check the assembled answer so a token split across events cannot reach the caller. */
export async function privateReply(response: Response, model: string, grant: Credential)
{
  const type = response.headers.get('content-type') ?? noText;
  if (!response.ok || !/^text\/event-stream\s*(?:;|$)/iu.test(type)) {
    await response.body?.cancel();
    throw new Error('Personal stream unavailable');
  }
  const stream = await readResponseText(response, maximumReplyBytes);
  const reply = completedReply(stream, model);
  const fields = [reply.text];
  for (const call of reply.calls ?? []) {
    const args = call.type === ToolKind.FunctionCall ? call.arguments : call.input;
    fields.push(call.id ?? noText, call.call_id, call.name, call.namespace ?? noText, args);
  }
  const text = fields.join('');
  for (const token of [grant.accessToken, grant.refreshToken]) {
    const patterns = credentialPatterns(token);
    if (containsCredentialText(text, patterns))
      throw new Error('Unsafe personal reply');
  }
  return reply;
}
