/** @file Observe frames sent to the local Computer without widening the WebSocket input type. */

import { vi } from 'vitest';

type BridgeFrame = string | Buffer | Uint8Array;
type FrameSink = { send(data: BridgeFrame): void };

/** Limit the observer to the text and binary frames sent by this bridge. */
export function observeFrames(socket: FrameSink, observer: FrameSink['send'])
{
  const sends = vi.spyOn(socket, 'send');
  sends.mockImplementation(observer);
}
