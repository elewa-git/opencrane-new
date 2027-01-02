/** @file Start the read-only terminal window as part of the desktop session. */

import { spawn } from 'node:child_process';
import { Socket } from 'node:net';
import { constants } from 'node:os';
import { terminalProgram, terminalArguments } from './terminal-launch.ts';

const terminalFailure = 'terminal_helper_failed';
const unrecognisedCode = 'UNKNOWN';
const processExit = 'exit';

/** Stop the desktop after a failure to launch the terminal. */
function stopAfterFailure(
  stage: string, stopDisplayServer: () => void, error: NodeJS.ErrnoException,
): void
{
  let code = unrecognisedCode;
  if (error instanceof Error && 'code' in error && typeof error.code === 'string'
    && Object.hasOwn(constants.errno, error.code)) {
    code = error.code;
  }
  // Keep only known operating-system error codes; messages and stderr can contain command output.
  const cause = { code };
  const failure = { event: terminalFailure, stage, cause };
  process.stderr.write(JSON.stringify(failure) + '\n');
  stopDisplayServer();
}

/** End the session when the required display process exits. */
function stopAfterExit(stopDisplayServer: () => void, code: number | null): void
{
  const cause = { exitCode: code };
  const failure = { event: terminalFailure, stage: processExit, cause };
  process.stderr.write(JSON.stringify(failure) + '\n');
  stopDisplayServer();
}

/** Connect the desktop's terminal process to its display and input. */
export function startTerminal(stopDisplayServer: () => void): void
{
  const env = { ...process.env, DISPLAY: ':1' };
  const stdio: ['pipe', 'ignore', 'ignore'] = ['pipe', 'ignore', 'ignore'];
  const options = { env, stdio };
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
