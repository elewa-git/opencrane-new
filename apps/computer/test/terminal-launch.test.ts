import { mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { terminalProgram, terminalArguments, isTerminalProcess } from '../src/terminal-launch.ts';

function checksTerminalIdentity(change: string) {
  const directory = mkdtempSync(join(tmpdir(), 'terminal-process-'));
  try {
    let args = [terminalProgram, ...terminalArguments, ''];
    let executable = terminalProgram;
    if (change === 'extra argument') args = [terminalProgram, ...terminalArguments, '--other', ''];
    if (change === 'other script') args = [terminalProgram, '/workspace/other.py', ''];
    if (change === 'other executable') executable = process.execPath;
    writeFileSync(join(directory, 'cmdline'), args.join('\0'));
    symlinkSync(executable, join(directory, 'exe'));
    expect(isTerminalProcess(directory)).toBe(change === 'unchanged');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
it.each(['unchanged', 'extra argument', 'other script', 'other executable'])(
  'recognises only the fixed terminal process: %s', checksTerminalIdentity);
