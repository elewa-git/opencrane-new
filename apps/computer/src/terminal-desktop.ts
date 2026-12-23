import { spawn } from 'node:child_process';
import { Socket } from 'node:net';
import { constants } from 'node:os';
import { terminalProgram, terminalArguments } from './terminal-launch.ts';

function stopAfterFailure(stage: string, stopDisplayServer: () => void, error: unknown): void {
  let code = 'UNKNOWN';
  if (error instanceof Error && 'code' in error && typeof error.code === 'string'
    && Object.hasOwn(constants.errno, error.code)) {
    code = error.code;
  }
  // Keep only known operating-system error codes; messages and stderr can contain command output.
  const cause = { code };
  const failure = { event: 'terminal_helper_failed', stage, cause };
  process.stderr.write(JSON.stringify(failure) + '\n');
  stopDisplayServer();
}

function stopAfterExit(stopDisplayServer: () => void, code: number | null): void {
  const cause = { exitCode: code };
  const failure = { event: 'terminal_helper_failed', stage: 'exit', cause };
  process.stderr.write(JSON.stringify(failure) + '\n');
  stopDisplayServer();
}

export function startTerminal(stopDisplayServer: () => void): void {
  const env = { ...process.env, DISPLAY: ':1' };
  const options = { env, stdio: ['pipe', 'ignore', 'ignore'] as ['pipe', 'ignore', 'ignore'] };
  const terminal = spawn(terminalProgram, terminalArguments, options);
  const inputOptions = { fd: 3 };
  const input = new Socket(inputOptions);
  input.pipe(terminal.stdin);
  const inputFailed = stopAfterFailure.bind(undefined, 'input', stopDisplayServer);
  const pipeFailed = stopAfterFailure.bind(undefined, 'pipe', stopDisplayServer);
  const launchFailed = stopAfterFailure.bind(undefined, 'launch', stopDisplayServer);
  const exited = stopAfterExit.bind(undefined, stopDisplayServer);
  input.on('error', inputFailed);
  terminal.stdin.on('error', pipeFailed);
  terminal.on('error', launchFailed);
  terminal.on('exit', exited);
}
