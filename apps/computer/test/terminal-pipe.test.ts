import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { terminalWriter } from '../src/terminal-pipe.ts';

function sendsFinalLineBeforeCompletion() {
  vi.useFakeTimers();
  const socket = new PassThrough();
  const publish = terminalWriter(socket);
  const running = { outputs: [{ threadId: 'thread', itemId: 'command', output: 'first\n' }] };
  const finished = { outputs: [{ threadId: 'thread', itemId: 'command', output: 'first\nlast' }] };
  try {
    publish(running);
    expect(socket.read()).toBeNull();
    publish(finished, true);
    const frame: unknown = socket.read();
    expect(Buffer.isBuffer(frame)).toBe(true);
    if (!Buffer.isBuffer(frame)) {
      throw new Error('The checked final output was not sent');
    }
    expect(JSON.parse(frame.toString())).toEqual(finished);
    vi.runAllTimers();
    expect(socket.read()).toBeNull();
  } finally {
    socket.destroy();
    vi.useRealTimers();
  }
}
it('sends the checked final line before waiting for the next live refresh',
  sendsFinalLineBeforeCompletion);
