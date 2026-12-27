/** @file Check handler logs in a process with no trace collector. */
import { expect, it } from 'vitest';

import { runHandler } from '../src/handler-log.ts';
import { recordingLogger } from '@opencrane/observability/testing/recording-logger';

// Keep this file separate from the tests that register a tracer provider.
// The default tracer supplies an all-zero id which must never appear in logs.
async function omitInactiveTrace()
{
  const { logger, lines } = recordingLogger();
  const run = {
    handler: 'settle-budget',
    eventId: 'evt_1',
    eventType: 'effect.observed',
    stream: 'budget-acme',
    attempt: 1,
  };

  await runHandler(logger, run, () => Promise.resolve('ok'));

  const records = lines();
  expect(records).toHaveLength(2);
  for (const record of records)
  {
    expect(record['trace_id']).toBeUndefined();
    expect(record['handler']).toBe('settle-budget');
  }
}

it('omits the all-zero trace id when no tracer is registered', omitInactiveTrace);
