import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { Socket } from 'node:net';
import { expect, it, vi } from 'vitest';
import { startTerminal } from '../src/terminal-desktop.ts';

vi.mock('node:child_process');
vi.mock('node:net');

function logsSafeTerminalFailure(stage: string, code: string) {
  let input = new PassThrough();
  class InputSocket extends PassThrough {
    constructor() {
      super();
      input = this;
    }
  }
  const stdin = new PassThrough();
  const terminal = Object.assign(new EventEmitter(), { stdin });
  const launch = vi.mocked(spawn);
  launch.mockReturnValue(terminal as unknown as ReturnType<typeof spawn>);
  vi.mocked(Socket).mockImplementation(InputSocket as unknown as typeof Socket);
  const write = vi.spyOn(process.stderr, 'write');
  write.mockReturnValue(true);
  const stopped = vi.fn();
  const details = { code, path: 'PRIVATE_TERMINAL_CONTENT',
    syscall: 'PRIVATE_TERMINAL_CONTENT', stack: 'PRIVATE_TERMINAL_CONTENT' };
  const error = Object.assign(new Error('PRIVATE_TERMINAL_CONTENT'), details);
  try {
    startTerminal(stopped);
    let source: EventEmitter = terminal;
    if (stage === 'pipe') {
      source = stdin;
    } else if (stage === 'input') {
      source = input;
    }
    source.emit('error', error);
    expect(stopped).toHaveBeenCalledOnce();
    expect(write).toHaveBeenCalledOnce();
    const line = String(write.mock.calls[0]?.[0]);
    const record: unknown = JSON.parse(line);
    const safeCode = code === 'PRIVATE_TERMINAL_CONTENT' ? 'UNKNOWN' : code;
    const expected = { event: 'terminal_helper_failed', stage, cause: { code: safeCode } };
    expect(record).toEqual(expected);
    expect(line).not.toContain('PRIVATE_TERMINAL_CONTENT');
  } finally {
    write.mockRestore();
    vi.clearAllMocks();
    input.destroy();
    stdin.destroy();
  }
}
it.each([['launch', 'ENOENT'], ['pipe', 'EPIPE'], ['input', 'ECONNRESET']])(
  'logs a safe cause when terminal %s fails', logsSafeTerminalFailure);

function dropsUnrecognisedCauseText() {
  logsSafeTerminalFailure('pipe', 'PRIVATE_TERMINAL_CONTENT');
}
it('does not log unrecognised error codes', dropsUnrecognisedCauseText);
