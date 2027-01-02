import { expect, it } from 'vitest';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';
import { documentToolsProbe } from '../support/probes/document-tools-probe.ts';

async function createsDeckWithInstalledPython(shellFlag: string, interpreter: string) {
  const options = { installedSource: true };
  const computer = await uploadComputer(true, '', options);
  try {
    const output = await computer.exec('node', '--experimental-strip-types',
      '--input-type=module', '-e', documentToolsProbe, '--', shellFlag, interpreter);
    expect(JSON.parse(output)).toEqual({ exitCode: 0, text: 'Deck opened: 1 slide\n' });
  } finally {
    await computer.close();
  }
}

it.each([
  ['-lc', 'python'], ['-lc', 'python3'],
])('creates and opens a slide deck through %s using %s',
  createsDeckWithInstalledPython, 30_000);
