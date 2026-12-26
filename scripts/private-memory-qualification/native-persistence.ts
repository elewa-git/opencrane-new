/** @file Keep a private turn open while the driver checks for writes and requests cleanup. */
import { createInterface } from 'node:readline';

import { runnerProtected } from '@opencrane/isolation/protection/runner';
import { startPersistenceNative } from './native-checks.ts';
import { persistenceRequest } from './native-persistence-request.ts';

const runnerLimitMs = 110_000;
type NativeRun = Awaited<ReturnType<typeof startPersistenceNative>>;

/** Clear the marker even when the native call or the protection check fails. */
async function handleInstruction(native: NativeRun, line: string): Promise<boolean>
{
  const parsed = persistenceRequest.safeParse(JSON.parse(line));
  if (!parsed.success || 'stop' in parsed.data)
    return false;
  if (runnerProtected() !== true)
    return false;
  if ('held' in parsed.data)
  {
    native.assertHeld();
    process.stdout.write('{"held":true}\n');
    return true;
  }
  const canary = Buffer.from(parsed.data.canary);
  try
  {
    const result = await native.attemptTool(parsed.data.tool, canary);
    process.stdout.write(`${JSON.stringify({ result })}\n`);
    // Keep an uncertain request open so the caller can inspect storage before Stop.
    return true;
  }
  finally
  {
    canary.fill(0);
  }
}

/** Confirm Stop only after the runner has closed the turn and removed its temporary home. */
async function run(): Promise<void>
{
  const challengeId = process.argv[2];
  if (!challengeId)
    throw new Error('invalid_challenge');
  if (runnerProtected() !== true)
    throw new Error('native_runner_unprotected');
  const native = await startPersistenceNative(challengeId);
  /** Stop the private turn if the input pipe remains open past the deadline. */
  function expired(): void
  {
    process.stdin.destroy();
    void native.stop();
  }
  /** Begin cleanup immediately if the driver disconnects. */
  function lostCaller(): void
  {
    void native.stop();
  }
  const deadline = setTimeout(expired, runnerLimitMs);
  process.stdout.write('{"ready":true}\n');
  process.stdin.once('end', lostCaller);
  const lines = createInterface({ input: process.stdin });
  try
  {
    for await (const line of lines)
    {
      const keepReading = await handleInstruction(native, line);
      if (!keepReading)
        break;
    }
  }
  finally
  {
    clearTimeout(deadline);
    lines.close();
    await native.stop();
  }
  process.stdout.write('{"stopped":true}\n');
}

/** Keep the failure reply free of private instructions and signal an unsuccessful exit. */
function refuse(): void
{
  process.stdout.write('{"result":"unknown"}\n');
  process.exitCode = 1;
}

const running = run();
running.catch(refuse);
