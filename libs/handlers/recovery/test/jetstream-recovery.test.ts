/** @file Check JetStream retry reports and delays with a controlled clock. */
import { mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { afterEach, expect, it, vi } from 'vitest';

import { recoverJetStreamOperation } from '@opencrane/handlers-recovery';
import type {
  JetStreamRecoveryOptions, JetStreamRecoveryReporter,
} from '@opencrane/handlers-recovery/types';
import { createLogger } from '@opencrane/observability';

const request = 'Dispatcher pull';
const expectedPhase = { Pending: 'retrying', Succeeded: 'recovered' } as const;
const delaysMs = [100, 200, 400, 800];

const unavailable = new Error('Temporary JetStream failure');
const permanent = new Error('Permanent JetStream failure');
const logger = createLogger('recovery-test', { level: 'silent' });

function fixture()
{
  mock.timers.enable({ apis: ['setTimeout'] });
  const stop = new AbortController();
  function isUnavailable(error: Error)
  {
    return error === unavailable;
  }
  const report = vi.fn<JetStreamRecoveryReporter>();
  const options: JetStreamRecoveryOptions = {
    operation: request, signal: stop.signal, logger, isUnavailable, report,
  };
  return { stop, report, options };
}

function resetTimers()
{
  mock.timers.reset();
}
afterEach(resetTimers);

async function advanceTime(milliseconds: number)
{
  mock.timers.tick(milliseconds);
  await setImmediate();
}

async function waitsBeforeEachRetry()
{
  const { options, report } = fixture();
  const read = vi.fn<() => Promise<string>>();
  for (let attempt = 0; attempt < delaysMs.length; attempt++) {
    read.mockRejectedValueOnce(unavailable);
  }
  read.mockResolvedValue('reply');
  const result = recoverJetStreamOperation(read, options);
  await advanceTime(0);
  for (const [index, wait] of delaysMs.entries()) {
    await advanceTime(wait - 1);
    const beforeWait = expect(read);
    beforeWait.toHaveBeenCalledTimes(index + 1);
    const progress = expect(report);
    progress.toHaveBeenLastCalledWith(
      { operation: request, phase: expectedPhase.Pending, attempts: index + 1 },
    );
    await advanceTime(1);
    const afterWait = expect(read);
    afterWait.toHaveBeenCalledTimes(index + 2);
  }
  const reply = expect(result);
  await reply.resolves.toBe('reply');
  const resumed = expect(report);
  resumed.toHaveBeenLastCalledWith(
    { operation: request, phase: expectedPhase.Succeeded, attempts: 4 },
  );
}
it('waits 100, 200, 400 and 800 ms before successive retries', waitsBeforeEachRetry);

async function cancelsBackoff()
{
  const { stop, options, report } = fixture();
  const read = vi.fn<() => Promise<string>>();
  read.mockRejectedValue(unavailable);
  const result = recoverJetStreamOperation(read, options);
  const outcome = expect(result);
  const rejected = outcome.rejects.toHaveProperty('name', 'AbortError');
  await advanceTime(0);
  await advanceTime(50);
  const priorReads = expect(read);
  priorReads.toHaveBeenCalledTimes(1);
  const priorReports = expect(report);
  priorReports.toHaveBeenCalledTimes(1);
  stop.abort();
  await rejected;
  await advanceTime(1500);
  const finalReads = expect(read);
  finalReads.toHaveBeenCalledTimes(1);
  const finalReports = expect(report);
  finalReports.toHaveBeenCalledTimes(1);
}
it('cancels a scheduled retry during its backoff wait', cancelsBackoff);

async function rejectsPermanentFailure()
{
  const { options, report } = fixture();
  const read = vi.fn<() => Promise<string>>();
  read.mockRejectedValue(permanent);
  const result = recoverJetStreamOperation(read, options);
  const outcome = expect(result);
  const rejected = outcome.rejects.toBe(permanent);
  await advanceTime(0);
  const initialRead = expect(read);
  initialRead.toHaveBeenCalledTimes(1);
  const noRetry = expect(report);
  noRetry.not.toHaveBeenCalled();
  await rejected;
}
it('rejects a permanent failure immediately', rejectsPermanentFailure);

/** Reject a non-Error driver failure unchanged before asking the retry policy about an Error. */
async function preservesDriverFailure()
{
  const { options, report } = fixture();
  const classify = vi.fn(options.isUnavailable);
  const operation = { ...options, isUnavailable: classify };
  const rawFailure = { code: 503 };
  const read = vi.fn<() => Promise<string>>();
  read.mockRejectedValueOnce(rawFailure);
  const result = recoverJetStreamOperation(read, operation);
  const outcome = expect(result);
  await outcome.rejects.toBe(rawFailure);
  const classifications = expect(classify);
  classifications.not.toHaveBeenCalled();
  const reports = expect(report);
  reports.not.toHaveBeenCalled();
}
it('preserves a non-Error failure without classifying or retrying it', preservesDriverFailure);
