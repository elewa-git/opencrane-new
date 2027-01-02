# Gateway tool settings

[Gateway tool settings](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-gateway-configuration/worker` | [src/configuration-worker.ts](src/configuration-worker.ts) |
| `@opencrane/tools-gateway-configuration/prepare` | [src/gateway-configuration.ts](src/gateway-configuration.ts) |
| `@opencrane/tools-gateway-configuration/report-check` | [src/report-check.ts](src/report-check.ts) |

## Contract

- `prepareGatewayConfigurationHandler` requires the complete saved event to match its trigger.
  It keeps the job deadline and cancellation signal in force, and a database lock keeps
  preparation and delivery in order.
- `gatewayConfigurationWorker` stops delivery when it closes or loses leadership. Closing waits
  for the active attempt to finish.
- `checkAndReport` reports a failed gateway check and preserves the original rejection, even
  when the cause is not an `Error` object.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/gateway/configuration
```
