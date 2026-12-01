import { spawn } from 'node:child_process';
import { Socket } from 'node:net';
import { terminalProgram, terminalArguments } from './terminal-launch.ts';

export function startTerminal(stopDisplayServer: () => void): void {
  const env = { ...process.env, DISPLAY: ':1' };
  const options = { env, stdio: ['pipe', 'ignore', 'ignore'] as ['pipe', 'ignore', 'ignore'] };
  const terminal = spawn(terminalProgram, terminalArguments, options);
  const inputOptions = { fd: 3 };
  const input = new Socket(inputOptions);
  input.pipe(terminal.stdin);
  input.on('error', stopDisplayServer);
  terminal.stdin.on('error', stopDisplayServer);
  terminal.on('error', stopDisplayServer);
  terminal.on('exit', stopDisplayServer);
}
