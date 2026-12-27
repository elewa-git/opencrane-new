/** @file Rebuild a private stream from checked personal replies for the member's computer. */

import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';

import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { chatGptPlanRefusalSchema } from '@opencrane/protocol-models-chatgpt/plan';

import { AnswerField, ResponseEvent } from '@opencrane/models-requests/values';
import type { modelAdmission } from '@opencrane/models-decisions-model-admission/model-admission';
import type { LocalCall } from '@opencrane/models-requests/types';
import type { ChatGptGrants } from '@opencrane/models-chatgpt-link/types';

const payer = 'chatgpt';
const uncertain = chatGptPlanRefusalSchema.shape.reason.enum.uncertain;
const conflictStatus = 409;
const refusalStatus = 403;

interface Message
{
  id: string;
  type: typeof AnswerField.Message;
  role: typeof AnswerField.Assistant;
  content: { type: typeof AnswerField.Text; text: string }[];
}

type ReplyFrame =
  | { type: typeof ResponseEvent.Created; response: { id: string } }
  | { type: typeof ResponseEvent.ItemAdded; item: Message }
  | { type: typeof ResponseEvent.TextDelta; delta: string }
  | { type: typeof ResponseEvent.ItemDone; item: Message | LocalCall }
  | {
    type: typeof ResponseEvent.Completed;
    response: { id: string; status: typeof AnswerField.Completed; model: string };
  };

/** Encode each data field on one line so answer text cannot introduce a second event. */
function frame(event: ReplyFrame)
{
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Rebuild the stream from checked fields. Codex executes local tools under its normal policy. */
function replyStream(text: string, model: string, calls: LocalCall[] = [])
{
  const id = 'resp_' + randomUUID();
  const message = {
    id: 'msg_' + randomUUID(), type: AnswerField.Message, role: AnswerField.Assistant,
  } as const;
  const content: Message['content'] = [{ type: AnswerField.Text, text }];
  const item = { ...message, content };
  const events: ReplyFrame[] = [{ type: ResponseEvent.Created, response: { id } }];
  if (text) {
    const start = { ...message, content: [] };
    events.push({ type: ResponseEvent.ItemAdded, item: start });
    events.push({ type: ResponseEvent.TextDelta, delta: text });
    events.push({ type: ResponseEvent.ItemDone, item });
  }
  for (const call of calls)
    events.push({ type: ResponseEvent.ItemDone, item: call });
  const response = { id, status: AnswerField.Completed, model } as const;
  events.push({ type: ResponseEvent.Completed, response });
  const frames = events.map(frame);
  return frames.join('');
}

/** Finish the private request here. Never release a gateway credential or a paid permit. */
export async function sendStandInReply(res: ServerResponse,
  admission: Awaited<ReturnType<typeof modelAdmission>>, grants: ChatGptGrants)
{
  if (admission.payer !== payer || !admission.reply) {
    throw new AuthorityRefused('Personal dispatch unavailable');
  }
  const reply = await admission.reply(grants);
  res.setHeader('x-opencrane-payer', admission.payer);
  if (reply.status !== AnswerField.Completed) {
    // A lost reply can follow a saved dispatch. Do not record a second, contradictory denial.
    const status = reply.status === uncertain ? conflictStatus : refusalStatus;
    res.writeHead(status);
    res.end(JSON.stringify(reply));
    return;
  }
  res.setHeader('content-type', 'text/event-stream');
  res.end(replyStream(reply.text, admission.request.model, reply.calls));
}
