/** @file Record the commands and input that Server and Ops send to kubectl without contacting a cluster. */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import type { z } from 'zod';

const emptyShellText = '';

/** Put a temporary kubectl on the path. Call close in a finally block to restore the path. */
export async function fakeKubectl(script = emptyShellText)
{
  const directory = await mkdtemp(`${tmpdir()}/kubectl-test-`);
  const previousPath = process.env['PATH'];
  const calls = `${directory}/calls`;
  const executable = `#!/bin/sh
printf '%s\\n' "$*" >> '${calls}'
case "$*" in
  *' get '*|*' delete '*|*'--dry-run=server'*) ;;
  *' replace '*|*' exec '*) cat > '${calls}.input' ;;
  *) cat >/dev/null ;;
esac
${script}
`;
  await writeFile(`${directory}/kubectl`, executable, { mode: 0o700 });
  process.env['PATH'] = `${directory}:${previousPath ?? emptyShellText}`;

  /** Read the recorded arguments in the order kubectl received them. */
  async function commands()
  {
    const output = await readFile(calls, 'utf8');
    const trimmed = output.trim();
    return trimmed.split('\n');
  }

  /** Restore the original executable search path and remove the test files. */
  async function close()
  {
    process.env['PATH'] = previousPath;
    await rm(directory, { recursive: true, force: true });
  }

  /** Check the last request against the schema supplied by the test before comparing it. */
  async function input<Request>(schema: z.ZodType<Request>): Promise<Request>
  {
    const content = await readFile(`${calls}.input`, 'utf8');
    return schema.parse(JSON.parse(content));
  }
  return { commands, close, input };
}
