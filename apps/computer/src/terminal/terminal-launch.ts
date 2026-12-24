import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export const terminalProgram = '/usr/bin/python3';
export const terminalArguments = ['/app/src/terminal/terminal-window.py'];

export function isTerminalProcess(directory: string, parent: string, launcher: string): boolean {
  if (parent !== launcher) {
    return false;
  }
  const argumentsWithEnd = [terminalProgram, ...terminalArguments, ''];
  const expectedCommand = argumentsWithEnd.join('\0');
  const actualCommand = readFileSync(`${directory}/cmdline`, 'utf8');
  if (actualCommand !== expectedCommand) {
    return false;
  }
  // Use readable launch details; Linux protects executable links across user IDs.
  const processName = readFileSync(`${directory}/comm`, 'utf8');
  return processName.trim() === basename(terminalProgram);
}
