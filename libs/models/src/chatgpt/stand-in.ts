import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { AuthorityRefused } from '../authority.ts';
import type { modelAdmission } from '../decision-context.ts';
import type { ChatGptPlanConfirmation } from './plan.ts';
import type { ChatGptGrants } from './link.ts';

/** Only older tests without a queued message supply a separate confirmation. */
export interface ChatGptStandIn {
  grants: ChatGptGrants;
  confirmation?: ChatGptPlanConfirmation;
}

/** Encode each data field on one line so answer text cannot introduce a second event. */
function frame(event: { type: string; [key: string]: unknown }) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Rebuild the development provider's text events using only the checked, complete answer. */
function textStream(text: string, model: string) {
  const id = 'resp_' + randomUUID();
  const message = { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant' };
  const content = [{ type: 'output_text', text }];
  const item = { ...message, content };
  const events = [
    { type: 'response.created', response: { id } },
    { type: 'response.output_item.added', item: { ...message, content: [] } },
    { type: 'response.output_text.delta', delta: text },
    { type: 'response.output_item.done', item },
    { type: 'response.completed', response: { id, status: 'completed', model } },
  ];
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
  res.end(textStream(reply.text, admission.request.model));
}
