/** @file Isolate each uploaded document and wait for the parser to stop before returning. */

import { Worker } from 'node:worker_threads';

import {
  InspectionMessage, InspectionRefusal, inspectionReason,
} from '@opencrane/files-inspection/refusal';

import { inspectionReady } from './inspection-messages.ts';

const startupDeadlineMs = 5000;
const inspectionDeadlineMs = 1500;
const resourceLimits = {
  maxOldGenerationSizeMb: 64,
  maxYoungGenerationSizeMb: 16,
  stackSizeMb: 4,
};
const timeoutMessage = 'File inspection timed out or exceeded limits';
const limitMessage = 'File inspection failed or exceeded limits';
const failureMessage = 'File inspection failed';
const publicMessages = new Set([
  InspectionMessage.UnsupportedFormat,
  InspectionMessage.UnsafeOffice,
  InspectionMessage.InvalidOffice,
  timeoutMessage, limitMessage, failureMessage,
]);

/** Keep the public reason while preventing a parser error from revealing document contents. */
function safeFailure(error: Error): InspectionRefusal
{
  if (publicMessages.has(error.message))
    return new InspectionRefusal(inspectionReason(error), error.message);
  const failure = new Error(failureMessage, { cause: error });
  return new InspectionRefusal(inspectionReason(failure), failureMessage);
}

/** Give startup and inspection separate deadlines, even if the worker never replies. */
export async function inspectFile(name: string, bytes: Buffer): Promise<string>
{
  const file = new URL('./types-worker.ts', import.meta.url);
  const workerData = { name, bytes };
  const options = { workerData, execArgv: ['--experimental-strip-types'], resourceLimits };
  const worker = new Worker(file, options);
  const inspection = Promise.withResolvers<string>();
  let finished = false;
  let timer = setTimeout(timedOut, startupDeadlineMs);

  /** Ignore late messages after a timeout or an error has already started shutdown. */
  async function finish(result: string | Error): Promise<void>
  {
    if (finished)
      return;
    finished = true;
    clearTimeout(timer);
    try {
      await worker.terminate();
    } catch (cause) {
      inspection.reject(new Error(failureMessage, { cause }));
      return;
    }
    if (result instanceof Error)
      inspection.reject(safeFailure(result));
    else
      inspection.resolve(result);
  }

  /** Stop work even if the parser cannot process another message. */
  function timedOut(): void
  {
    void finish(new Error(timeoutMessage));
  }

  /** Start the shorter deadline only when the parser has loaded. */
  function receive(result: string | Error): void
  {
    if (finished)
      return;
    if (result === inspectionReady)
    {
      clearTimeout(timer);
      timer = setTimeout(timedOut, inspectionDeadlineMs);
      return;
    }
    if (typeof result === 'string' || result instanceof Error)
      void finish(result);
    else
      failed();
  }

  /** Keep runtime details out of the refusal returned to the member. */
  function exhausted(cause: Error): void
  {
    void finish(new Error(limitMessage, { cause }));
  }

  /** Refuse an unexpected exit or an invalid message without exposing the input. */
  function failed(): void
  {
    void finish(new Error(failureMessage));
  }

  worker.on('message', receive);
  worker.once('error', exhausted);
  worker.once('exit', failed);
  return inspection.promise;
}
