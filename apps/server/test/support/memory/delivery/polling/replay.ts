/** @file Keep a private reply pending so delivery checks can detect an unintended replay. */

import type { Data } from 'ws';

import { SessionFrame } from '../../../../conversations/examples.ts';
import { ContextExample } from '../../../../memory/context/examples.ts';
import { PollExample } from './examples.ts';
import { computer, link, frameSchema, readMessage, flush, observeFrames } from './installation.ts';

/** Send one unconfirmed reply and record any later stop or replay of its text. */
export async function retainPrivateReply(text: string)
{
  const send = link.socket.send.bind(link.socket);
  const observed = { stops: 0, replayed: false };

  /** Suppress acknowledgements so the Computer retains unconfirmed output. */
  function holdAcknowledgements(data: Data)
  {
    if (typeof data === 'string') {
      const decoded = readMessage(data);
      const frame = frameSchema.parse(decoded);
      if (frame.type === ContextExample.Acknowledged && !('token' in frame))
        return;
      if (frame.type === PollExample.Stop)
        observed.stops++;
    }
    send(data);
  }
  const sendSpy = observeFrames(link.socket);
  sendSpy.mockImplementation(holdAcknowledgements);
  computer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: PollExample.Thread, itemId: 'reply', delta: text } });
  await flush();
  await link.settled();

  /** Record a replay even when it arrives after the resume request has completed. */
  function inspect(raw: Buffer)
  {
    const message = raw.toString();
    if (message.includes(text))
      observed.replayed = true;
  }

  /** Resume from the first message and optionally offer a late update before reconnecting. */
  async function resume(includeLateUpdate = false)
  {
    link.socket.on('message', inspect);
    if (includeLateUpdate) {
      computer.channel.notification({ method: 'item/agentMessage/delta',
        params: { threadId: PollExample.Thread, itemId: 'late', delta: text } });
    }
    send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
    await flush();
  }
  return { observed, resume };
}
