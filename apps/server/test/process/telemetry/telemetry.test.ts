/** @file Exercise trace startup and shutdown without contacting a collector. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReportFlushFailure } from '../../../src/telemetry/telemetry.types.ts';

const sdk = {
  created: 0,
  started: 0,
  flush: vi.fn<() => Promise<void>>(),
};

/** Record the SDK lifecycle and allow a test to supply the next flush failure. */
function tracingModule()
{
  /** Track each instance separately from the number of times it starts. */
  class NodeSDK
  {
    /** Count construction so a second start cannot quietly replace the active SDK. */
    constructor()
    {
      sdk.created += 1;
    }

    /** Record startup without launching a background worker. */
    start(): void
    {
      sdk.started += 1;
    }

    /** Let tests simulate both ordinary errors and unsupported causes. */
    shutdown(): Promise<void>
    {
      return sdk.flush();
    }
  }

  return { NodeSDK };
}

/** Replace the exporter so no spans can leave the test. */
function exporterModule()
{
  class OTLPTraceExporter
  {
  }

  return { OTLPTraceExporter };
}

vi.mock('@opentelemetry/sdk-node', tracingModule);
vi.mock('@opentelemetry/exporter-trace-otlp-http', exporterModule);

const {
  resolveTelemetryEnabled, shutdownTelemetry, startTelemetry,
} = await import('../../../src/telemetry/telemetry.ts');

const service = { serviceName: 'test' };
const endpointUrl = 'http://collector:4318';
const endpoint = { OTEL_EXPORTER_OTLP_ENDPOINT: endpointUrl };
const enabledService = { serviceName: 'a', enabled: true };

/** Treat a blank value rendered by Helm as an absent collector. */
function resolvesEndpoint()
{
  const blank = { OTEL_EXPORTER_OTLP_ENDPOINT: '' };
  assert.equal(resolveTelemetryEnabled(service, {}), false);
  assert.equal(resolveTelemetryEnabled(service, endpoint), true);
  assert.equal(resolveTelemetryEnabled(service, blank), false);
}

/** Give an explicit decision priority over collector discovery. */
function honoursOverride()
{
  const disabled = { ...service, enabled: false };
  const enabled = { ...service, enabled: true };
  assert.equal(resolveTelemetryEnabled(disabled, endpoint), false);
  assert.equal(resolveTelemetryEnabled(enabled, {}), true);
}

/** Exercise configuration separately from creating the SDK. */
function configuration()
{
  it('is off by default, on when an endpoint is set, and off again when it is set but empty '
    + '(a blank Helm value renders as "")', resolvesEndpoint);
  it('lets an explicit `enabled` option override the environment either way', honoursOverride);
}

describe('resolveTelemetryEnabled', configuration);

/** Reset the mocked SDK and ignore collector settings inherited from the shell. */
function resetTracing()
{
  sdk.created = 0;
  sdk.started = 0;
  sdk.flush.mockReset();
  sdk.flush.mockResolvedValue(undefined);
  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '');
  vi.stubEnv('OTEL_SERVICE_NAME', undefined);
  vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', undefined);
}

/** Release any SDK left active and restore the original environment. */
async function restoreTracing()
{
  await shutdownTelemetry();
  vi.unstubAllEnvs();
}

/** Start only when a collector appears, then keep the same instance across repeated calls. */
async function startsOnce()
{
  const server = { serviceName: 'opencrane-server-test' };
  startTelemetry(server);
  await shutdownTelemetry();
  assert.equal(sdk.created, 0);
  assert.equal(sdk.flush.mock.calls.length, 0);

  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', endpointUrl);
  startTelemetry(server);
  startTelemetry(server);

  assert.equal(sdk.created, 1);
  assert.equal(sdk.started, 1);
  assert.equal(process.env['OTEL_SERVICE_NAME'], server.serviceName);
}

/** Keep shutdown available and report the original error when the collector is unreachable. */
async function restartsAfterFailedFlush()
{
  startTelemetry(enabledService);
  await shutdownTelemetry();
  assert.equal(sdk.flush.mock.calls.length, 1);

  startTelemetry(enabledService);
  const failure = new Error('connect ECONNREFUSED 127.0.0.1:9');
  sdk.flush.mockRejectedValueOnce(failure);
  const onError = vi.fn<ReportFlushFailure>();
  assert.equal(await shutdownTelemetry(onError), undefined);
  assert.deepEqual(onError.mock.calls, [[failure]]);
  startTelemetry(enabledService);
  assert.equal(sdk.created, 3);
}

/** Withhold an unsupported cause from the service reporting the failure. */
async function redactsUnsupportedCause()
{
  startTelemetry(enabledService);
  sdk.flush.mockRejectedValueOnce(Symbol('PRIVATE_FAILURE'));
  const onError = vi.fn<ReportFlushFailure>();
  assert.equal(await shutdownTelemetry(onError), undefined);
  assert.deepEqual(onError.mock.calls, [['[Redacted]']]);
}

/** Allow the calling service to treat loss of trace data as a shutdown failure. */
async function propagatesServiceFailure()
{
  startTelemetry(enabledService);
  const causeText = 'collector unavailable';
  sdk.flush.mockRejectedValueOnce(causeText);
  const failure = new Error('shutdown failed');

  /** Confirm the original detail reached the caller before rejecting shutdown. */
  const reportFailure: ReportFlushFailure = function reportFailure(cause)
  {
    assert.equal(cause, causeText);
    throw failure;
  };

  const stopped = expect(shutdownTelemetry(reportFailure));
  await stopped.rejects.toBe(failure);
}

/** Leave shutdown harmless if the service never started tracing. */
async function skipsAbsentSdk()
{
  const onError = vi.fn<ReportFlushFailure>();
  assert.equal(await shutdownTelemetry(), undefined);
  assert.equal(await shutdownTelemetry(onError), undefined);
  assert.equal(onError.mock.calls.length, 0);
}

/** Isolate each service lifecycle and its environment settings. */
function lifecycle()
{
  beforeEach(resetTracing);
  afterEach(restoreTracing);
  it('starts no SDK when no collector is configured, then starts one SDK once when an endpoint '
    + 'is set, even if called twice, and names the service', startsOnce);
  it('flushes the SDK on shutdown and can start again; a failed flush (collector unreachable) '
    + 'does not reject but goes to onError', restartsAfterFailedFlush);
  it('hides unsupported causes before reporting a failed flush', redactsUnsupportedCause);
  it('keeps ordinary failure details and lets the server signal a failed shutdown',
    propagatesServiceFailure);
  it('is safe to call shutdownTelemetry when it was never started, with or without onError',
    skipsAbsentSdk);
}

describe('startTelemetry / shutdownTelemetry', lifecycle);
