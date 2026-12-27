import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { AuthorityRefused } from '@opencrane/authz/checks/authority';
import type { modelAdmission } from '../decision-context.ts';
import type { LocalCall } from '../admission/model-request.types.ts';
import type { ChatGptGrants } from '../admission/chatgpt/link.types.ts';

/** Encode each data field on one line so answer text cannot introduce a second event. */
function frame(event: { type: string; [key: string]: unknown }) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Rebuild the stream from checked fields. Codex executes local tools under its normal policy. */
function replyStream(text: string, model: string, calls: LocalCall[] = []) {
  const id = 'resp_' + randomUUID();
  const message = { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant' };
  const content = [{ type: 'output_text', text }];
  const item = { ...message, content };
  const events: Parameters<typeof frame>[0][] = [{ type: 'response.created', response: { id } }];
  if (text) {
    events.push({ type: 'response.output_item.added', item: { ...message, content: [] } });
    events.push({ type: 'response.output_text.delta', delta: text });
    events.push({ type: 'response.output_item.done', item });
  }
  for (const call of calls) events.push({ type: 'response.output_item.done', item: call });
  events.push({ type: 'response.completed', response: { id, status: 'completed', model } });
  const frames = events.map(frame);
  return frames.join('');
}

/** Finish the private request here. Never release a gateway credential or a paid permit. */
export async function sendStandInReply(res: ServerResponse,
  admission: Awaited<ReturnType<typeof modelAdmission>>, grants: ChatGptGrants) {
  if (admission.payer !== 'chatgpt' || !admission.reply) {
    throw new AuthorityRefused('Personal dispatch unavailable');
  }
  const reply = await admission.reply(grants);
  res.setHeader('x-opencrane-payer', admission.payer);
  if (reply.status !== 'completed') {
    // A lost reply can follow a saved dispatch. Do not record a second, contradictory denial.
    res.writeHead(reply.status === 'uncertain' ? 409 : 403);
    res.end(JSON.stringify(reply));
    return;
  }
  res.setHeader('content-type', 'text/event-stream');
  res.end(replyStream(reply.text, admission.request.model, reply.calls));
}
