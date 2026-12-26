/** @file Exercise trace startup and shutdown without contacting a collector. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReportFlushFailure } from '../../../src/telemetry/telemetry.types.ts';

// Never start a collector. Use the mock's rejected values to cover failures
// that do not follow the SDK's documented Error convention.
const sdk = vi.hoisted(() => ({
  created: 0,
  started: 0,
  flush: vi.fn<() => Promise<void>>(),
}));

vi.mock('@opentelemetry/sdk-node', () => ({
  NodeSDK: class {
    constructor() {
      sdk.created += 1;
    }
    start(): void {
      sdk.started += 1;
    }
    shutdown(): Promise<void> {
      return sdk.flush();
    }
  },
}));
vi.mock('@opentelemetry/exporter-trace-otlp-http', () => ({ OTLPTraceExporter: class {} }));

const { resolveTelemetryEnabled, shutdownTelemetry, startTelemetry } = await import('../../../src/telemetry/telemetry.ts');

describe('resolveTelemetryEnabled', () => {
  const service = { serviceName: 'test' };
  const endpoint = { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318' };

  it('is off by default, on when an endpoint is set, and off again when it is set but empty (a blank Helm value renders as "")', () => {
    expect(resolveTelemetryEnabled(service, {})).toBe(false);
    expect(resolveTelemetryEnabled(service, endpoint)).toBe(true);
    expect(resolveTelemetryEnabled(service, { OTEL_EXPORTER_OTLP_ENDPOINT: '' })).toBe(false);
  });

  it('lets an explicit `enabled` option override the environment either way', () => {
    expect(resolveTelemetryEnabled({ ...service, enabled: false }, endpoint)).toBe(false);
    expect(resolveTelemetryEnabled({ ...service, enabled: true }, {})).toBe(true);
  });
});

describe('startTelemetry / shutdownTelemetry', () => {
  beforeEach(() => {
    sdk.created = 0;
    sdk.started = 0;
    sdk.flush.mockReset();
    sdk.flush.mockResolvedValue(undefined);
    // Set explicitly, so the result never depends on what the host shell exports.
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', '');
    vi.stubEnv('OTEL_SERVICE_NAME', undefined);
    vi.stubEnv('OTEL_RESOURCE_ATTRIBUTES', undefined);
  });

  afterEach(async () => {
    await shutdownTelemetry();
    vi.unstubAllEnvs();
  });

  it('starts no SDK when no collector is configured, then starts one SDK once when an endpoint is set, even if called twice, and names the service', async () => {
    startTelemetry({ serviceName: 'opencrane-server-test' });
    await shutdownTelemetry();
    expect(sdk.created).toBe(0);
    expect(sdk.flush).not.toHaveBeenCalled();

    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://collector:4318');
    startTelemetry({ serviceName: 'opencrane-server-test' });
    startTelemetry({ serviceName: 'opencrane-server-test' });

    expect(sdk).toMatchObject({ created: 1, started: 1 });
    expect(process.env['OTEL_SERVICE_NAME']).toBe('opencrane-server-test');
  });

  it('flushes the SDK on shutdown and can start again; a failed flush (collector unreachable) does not reject but goes to onError', async () => {
    startTelemetry({ serviceName: 'a', enabled: true });
    await shutdownTelemetry();
    expect(sdk.flush).toHaveBeenCalledOnce();

    startTelemetry({ serviceName: 'a', enabled: true });
    const failure = new Error('connect ECONNREFUSED 127.0.0.1:9');
    sdk.flush.mockRejectedValueOnce(failure);
    const onError = vi.fn();
    await expect(shutdownTelemetry(onError)).resolves.toBeUndefined();

    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
    startTelemetry({ serviceName: 'a', enabled: true });
    expect(sdk.created).toBe(3);
  });

  it('hides unsupported causes before reporting a failed flush', async () => {
    startTelemetry({ serviceName: 'a', enabled: true });
    sdk.flush.mockRejectedValueOnce(Symbol('PRIVATE_FAILURE'));
    const onError = vi.fn();

    await expect(shutdownTelemetry(onError)).resolves.toBeUndefined();

    expect(onError).toHaveBeenCalledExactlyOnceWith('[Redacted]');
  });

  it('keeps ordinary failure details and lets the server signal a failed shutdown', async () => {
    startTelemetry({ serviceName: 'a', enabled: true });
    sdk.flush.mockRejectedValueOnce('collector unavailable');
    const failure = new Error('shutdown failed');

    const reportFailure: ReportFlushFailure = function reportFailure(cause)
    {
      expect(cause).toBe('collector unavailable');
      throw failure;
    };

    await expect(shutdownTelemetry(reportFailure)).rejects.toBe(failure);
  });

  it('is safe to call shutdownTelemetry when it was never started, with or without onError', async () => {
    await expect(shutdownTelemetry()).resolves.toBeUndefined();
    await expect(shutdownTelemetry(vi.fn())).resolves.toBeUndefined();
  });
});
