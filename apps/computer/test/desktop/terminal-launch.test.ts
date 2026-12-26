import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { terminalProgram, terminalArguments, isTerminalProcess } from '../../src/terminal/terminal-launch.ts';

function checksTerminalIdentity(change: string) {
  const prefix = join(tmpdir(), 'terminal-process-');
  const directory = mkdtempSync(prefix);
  try {
    let args = [terminalProgram, ...terminalArguments, ''];
    let processName = 'python3';
    let parent = '42';
    if (change === 'extra argument') {
      args = [terminalProgram, ...terminalArguments, '--other', ''];
    }
    if (change === 'other script') {
      args = [terminalProgram, '/workspace/other.py', ''];
    }
    if (change === 'other process name') {
      processName = 'node';
    }
    if (change === 'other parent') {
      parent = '43';
    }
    const commandPath = join(directory, 'cmdline');
    const commandLine = args.join('\0');
    writeFileSync(commandPath, commandLine);
    const processNamePath = join(directory, 'comm');
    writeFileSync(processNamePath, processName + '\n');
    expect(isTerminalProcess(directory, parent, '42')).toBe(change === 'unchanged');
  } finally {
    const removeOptions = { recursive: true, force: true };
    rmSync(directory, removeOptions);
  }
}
it.each(['unchanged', 'extra argument', 'other script', 'other process name', 'other parent'])(
  'recognises only the fixed terminal process: %s', checksTerminalIdentity);
