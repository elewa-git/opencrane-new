import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { uploadComputer } from '../../server/test/support/upload-computer.ts';

async function createsDeckWithInstalledPython(shellFlag: string, interpreter: string) {
  const computer = await uploadComputer();
  try {
    const probeUrl = new URL('./support/document-tools-probe.mjs', import.meta.url);
    const probe = await readFile(probeUrl, 'utf8');
    const output = await computer.exec('node', '--experimental-strip-types',
      '--input-type=module', '-e', probe, '--', shellFlag, interpreter);
    expect(JSON.parse(output)).toEqual({ exitCode: 0, text: 'Deck opened: 1 slide\n' });
  } finally {
    await computer.close();
  }
}

it.each([
  ['-c', 'python'], ['-c', 'python3'], ['-lc', 'python'], ['-lc', 'python3'],
])('creates and opens a slide deck through %s using %s',
  createsDeckWithInstalledPython, 30_000);
