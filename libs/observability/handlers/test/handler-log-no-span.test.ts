/** @file Check handler logs in a process with no trace collector. */
import { assert, it } from 'vitest';

import { recordingLogger } from '@opencrane/observability/testing/recording-logger';

import { runHandler } from '../src/handler-log.ts';
import { run, succeed } from './attempt.ts';

/** A disabled tracer gives an all-zero id that must never appear in the log. */
async function omitInactiveTrace()
{
  const { logger, lines } = recordingLogger();
  await runHandler(logger, run, succeed);

  const records = lines();
  assert.lengthOf(records, 2);
  for (const record of records)
  {
    assert.isUndefined(record['trace_id']);
    assert.strictEqual(record['handler'], 'settle-budget');
  }
}

it('omits the all-zero trace id when no tracer is registered', omitInactiveTrace);
