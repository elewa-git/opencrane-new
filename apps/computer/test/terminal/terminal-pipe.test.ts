import { PassThrough } from 'node:stream';
import { expect, it, vi } from 'vitest';
import { terminalWriter } from '../../src/terminal/output/terminal-pipe.ts';
import { executorOutput } from '../../src/terminal/output/executor-output.ts';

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

async function keepsOnlyFilteredReplayWhilePipeIsBusy() {
  vi.useFakeTimers();
  const socketOptions = { highWaterMark: 1 };
  const socket = new PassThrough(socketOptions);
  const write = terminalWriter(socket);
  const environment = { SESSION_SECRET: 'dummy-replay-secret' };
  const owner = Symbol();
  const observer = executorOutput(write, environment);
  const metadata = { threadId: 'thread', toolCallId: 'command' };
  const params = { processId: 'process', metadata };
  const request = { method: 'process/start', params };
  observer.request(owner, request);
  function output(text: string, seq: number) {
    const bytes = Buffer.from(text);
    const chunk = bytes.toString('base64');
    const params = { processId: 'process', stream: 'stdout', seq, chunk };
    const message = { method: 'process/output', params };
    const line = JSON.stringify(message);
    observer.response(owner, line);
    vi.runAllTimers();
  }
  try {
    output('dummy-replay-', 1);
    output('secret\nfirst\n', 2);
    output('second\n', 3);
    const received: string[] = [];
    function collect(bytes: Buffer) {
      const text = bytes.toString();
      received.push(text);
    }
    // Attach after output was produced, then release the queued latest screen.
    socket.on('data', collect);
    await vi.runAllTimersAsync();
    const history = received.join('');
    expect(history).not.toContain('dummy-replay-');
    expect(history).not.toContain('dummy-replay-secret');
    expect(history).toContain('[hidden]');
    expect(history).toContain('second');
    socket.off('data', collect);
    output('after reconnect\n', 4);
    socket.on('data', collect);
    await vi.runAllTimersAsync();
    const replay = received.join('');
    expect(replay).not.toContain('dummy-replay-');
    expect(replay).toContain('after reconnect');
  } finally {
    socket.destroy();
    vi.useRealTimers();
  }
}
it('keeps delayed and reconnected desktop pipe buffers free of raw history',
  keepsOnlyFilteredReplayWhilePipeIsBusy);
