/** @file Start optional tracing for one service and flush buffered spans at shutdown. */
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

import { logCauseSchema } from '@opencrane/observability-sanitisation';
import type { ReportFlushFailure, TelemetryOptions } from './telemetry.types.ts';

/** Check whether telemetry should start without using the network or changing global state. */
export function resolveTelemetryEnabled(
  opts: TelemetryOptions,
  env: NodeJS.ProcessEnv = process.env,
): boolean
{
  return opts.enabled ?? Boolean(env['OTEL_EXPORTER_OTLP_ENDPOINT']);
}

/** Keep the running SDK so shutdownTelemetry() can flush it. Stay null if it never starts. */
let sdk: NodeSDK | null = null;

/**
 * Start the OpenTelemetry SDK with an OTLP/HTTP trace exporter pointed at
 * `OTEL_EXPORTER_OTLP_ENDPOINT`. Do nothing when disabled or already running.
 */
export function startTelemetry(opts: TelemetryOptions): void
{
  if (!resolveTelemetryEnabled(opts) || sdk !== null)
    return;

  process.env['OTEL_SERVICE_NAME'] ??= opts.serviceName;
  if (opts.serviceVersion !== undefined)
  {
    const existing = process.env['OTEL_RESOURCE_ATTRIBUTES'];
    const versionAttribute = `service.version=${opts.serviceVersion}`;
    const attributes = existing === undefined ? versionAttribute : `${existing},${versionAttribute}`;
    process.env['OTEL_RESOURCE_ATTRIBUTES'] = attributes;
  }

  const traceExporter = new OTLPTraceExporter();
  sdk = new NodeSDK({ traceExporter });
  sdk.start();
}

/**
 * Flush and stop the OpenTelemetry SDK. Call this during graceful shutdown.
 * Do nothing when telemetry never started.
 *
 * Send checked causes to the service so it can log a failed flush. Without a
 * callback the error is dropped. A callback that throws rejects shutdown.
 */
export async function shutdownTelemetry(onError?: ReportFlushFailure): Promise<void>
{
  if (sdk === null)
    return;

  const running = sdk;
  sdk = null;
  try {
    await running.shutdown();
  } catch (err) {
    onError?.(logCauseSchema.parse(err));
  }
}
