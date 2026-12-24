import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

async function checksOversizedChunkWithinComputerMemory() {
  const execute = promisify(execFile);
  const script = `import assert from 'node:assert/strict';
import { terminalOutputFilter } from './apps/computer/src/terminal/output/terminal-output-filter.ts';
const environment = {};
const filter = terminalOutputFilter(environment);
const text = 'x'.repeat(64 * 1024 * 1024);
assert.equal(filter.append(text), '');
assert.equal(filter.append('\\nordinary output\\n'), '[Long line hidden]\\nordinary output\\n');
console.log('PASS oversized chunk and following output');
`;
  const args = ['--max-old-space-size=128', '--experimental-strip-types',
    '--input-type=module', '-e', script];
  const command = ['--core=0:0', '--', process.execPath, ...args];
  const result = await execute('prlimit', command);
  expect(result.stdout).toContain('PASS oversized chunk and following output');
}
it('hides a 64 MiB output chunk within the computer memory limit and releases the next line',
  checksOversizedChunkWithinComputerMemory);
