/** @file Check that Server logs failed telemetry delivery and still closes its listener. */

import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';

import { startTelemetry } from '../../../src/telemetry/telemetry.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../../src/server.ts';

/** Simulate an unreachable collector without waiting for the real SDK to time out. */
function offlineCollector()
{
  class NodeSDK
  {
    /** Start without opening a connection to a real collector. */
    start(): void
    {
      // The test exercises the final flush only.
    }

    /** Fail when Server asks the collector to flush its last spans. */
    shutdown(): Promise<void>
    {
      return Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:9'));
    }
  }
  return { NodeSDK };
}

/** Keep the exporter local so this test cannot send traces. */
function localExporter()
{
  class OTLPTraceExporter
  {
    // The test SDK never exports a span.
  }
  return { OTLPTraceExporter };
}

vi.mock('@opentelemetry/sdk-node', offlineCollector);
vi.mock('@opentelemetry/exporter-trace-otlp-http', localExporter);

const failureMessage = 'telemetry shutdown failed';
const logEntry = z.record(z.string(), z.json());
const failureEntry = z.object({
  level: z.number(),
  err: z.object({ message: z.string() }),
});

/** Release the test log level after each run. */
function restoreLogging()
{
  vi.unstubAllEnvs();
}

afterEach(restoreLogging);

/** Validate every log line before checking the first shutdown failure. */
function shutdownFailure(text: string)
{
  const entries: z.infer<typeof logEntry>[] = [];
  for (const line of text.split('\n')) {
    if (line)
      entries.push(logEntry.parse(JSON.parse(line)));
  }
  /** Separate this failure from errors reported by other shutdown hooks. */
  function isFailure(entry: z.infer<typeof logEntry>)
  {
    return entry['msg'] === failureMessage;
  }
  return failureEntry.parse(entries.find(isFailure));
}

/** Keep the original connection failure available to operators after a clean shutdown. */
async function closesAndLogsFailure()
{
  vi.stubEnv('LOG_LEVEL', 'info');
  const chunks: string[] = [];

  /** Collect output from the same destination that receives Server logs. */
  function write(message: string)
  {
    chunks.push(message);
  }

  const app = buildServer(testAuthConfig(), { logDestination: { write } });
  startTelemetry({ serviceName: 'opencrane-server-test', enabled: true });
  assert.equal(await app.close(), undefined);

  const failure = shutdownFailure(chunks.join(''));
  assert.equal(failure.level, 50);
  assert.match(failure.err.message, /ECONNREFUSED/u);
}

/** Keep mocks confined to the collector failure scenario. */
function collectorFailure()
{
  it('still closes cleanly and logs the failure, instead of app.close() rejecting',
    closesAndLogsFailure);
}

describe('closing the server when the telemetry flush fails', collectorFailure);
