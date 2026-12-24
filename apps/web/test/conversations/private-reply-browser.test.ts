import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { z } from 'zod';

const processTimeoutMs = 240_000;
const scenarioTimeoutMs = 250_000;
const processOutput = z.object({ stderr: z.string() });

/** Require the retention check to fail and preserve unrelated process failures for diagnosis. */
async function _failureOutput(check: Promise<z.output<typeof processOutput>>): Promise<string>
{
  try
  {
    await check;
  }
  catch (cause)
  {
    const failure = processOutput.safeParse(cause);
    if (!failure.success)
      throw cause;
    return failure.data.stderr;
  }
  throw new Error('The browser check missed a deliberately retained private reply');
}

/** Verify sign-out, collection of cleared copies and the symptoms of deliberate retention. */
async function signOutInAnotherTab(): Promise<void>
{
  const options = {
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    timeout: processTimeoutMs,
  };
  const execute = promisify(execFile);
  const argumentsList = ['scripts/check-private-reply-signout.mjs'];
  const result = await execute(process.execPath, argumentsList, options);
  expect(result.stdout).toContain('PASS two-tab sign-out and return-time session checks in Chromium');
  const retentionArguments = ['scripts/check-private-reply-retention.mjs'];
  const retention = await execute(process.execPath, retentionArguments, options);
  expect(retention.stdout).toContain('PASS cleared private copies and diagrams are collectible');
  const retainedArguments = [...retentionArguments, '--retain-for-test'];
  const retained = execute(process.execPath, retainedArguments, options);
  const diagnostic = await _failureOutput(retained);
  const diagnosticNames = ['heldClipboardCallback', 'Markdown component:', 'Markdown element:'];
  for (const name of diagnosticNames)
    expect(diagnostic).toContain(name);
  const displayArguments = ['scripts/capture-p4-15-pr3l.mjs', '--development'];
  const display = await execute(process.execPath, displayArguments, options);
  expect(display.stdout).toContain('PASS private reply display, clearance and captures');
}

it('clears private replies when another tab signs out, including a missed notification',
  signOutInAnotherTab, scenarioTimeoutMs);
