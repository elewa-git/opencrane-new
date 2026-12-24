/** Set the service identity and decide whether to connect to a trace collector. */
export interface TelemetryOptions
{
  /** Name this service in collector data, for example "opencrane-server". */
  serviceName: string;
  /** Add this service version to every span. */
  serviceVersion?: string;
  /**
   * Start the SDK only when
   * `OTEL_EXPORTER_OTLP_ENDPOINT` is set, so a laptop or CI run with no
   * collector configured - which is every test run - stays silent.
   */
  enabled?: boolean;
}
