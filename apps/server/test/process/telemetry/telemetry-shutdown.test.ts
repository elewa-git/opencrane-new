/** @file Check that Server logs failed telemetry delivery and still closes its listener. */

import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import { z } from 'zod';

import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../../src/server.ts';
import { startTelemetry } from '../../../src/telemetry/telemetry.ts';

const flush = vi.fn<() => Promise<void>>();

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
      return flush();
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
const loggedError = z.object({ message: z.string(), type: z.string(), stack: z.string() });
const failureEntry = z.object({
  level: z.number(),
  err: z.union([loggedError, z.string()]),
});

/** Release the test log level after each run. */
function restoreLogging()
{
  flush.mockReset();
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

/** Pass a rejected value through the installed close hook and check the actual log entry. */
async function closeAfterFailure(cause: Error | string | symbol)
{
  flush.mockRejectedValueOnce(cause);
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
  assert.equal(flush.mock.calls.length, 1);
  return failure.err;
}

/** Keep the original connection failure available to operators after a clean shutdown. */
async function closesAndLogsFailure()
{
  const cause = new Error('connect ECONNREFUSED 127.0.0.1:9');
  const failure = await closeAfterFailure(cause);
  assert.ok(typeof failure !== 'string');
  assert.match(failure.message, /ECONNREFUSED/u);
  assert.equal(failure.message, cause.message);
  assert.equal(failure.type, cause.name);
  assert.equal(failure.stack, cause.stack);
}

/** Keep a plain rejection readable when the SDK supplies no Error instance. */
async function logsText()
{
  const message = 'Collector unavailable';
  assert.equal(await closeAfterFailure(message), message);
}

/** Leave unsupported values hidden even when the SDK supplies a private description. */
async function hidesSymbol()
{
  const cause = Symbol('PRIVATE_DESCRIPTION');
  assert.equal(await closeAfterFailure(cause), '[Redacted]');
}

/** Keep mocks confined to the collector failure scenario. */
function collectorFailure()
{
  it('still closes cleanly and logs the failure, instead of app.close() rejecting',
    closesAndLogsFailure);
  it('preserves the original text when the collector rejects with a string', logsText);
  it('keeps unsupported failures redacted when closing Server', hidesSymbol);
}

describe('closing the server when the telemetry flush fails', collectorFailure);
