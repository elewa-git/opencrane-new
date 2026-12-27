# Gateway setup and usage

[Gateway setup and usage](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-gateway-runtime` | [src/gateway.ts](src/gateway.ts) |
| `@opencrane/models-gateway-runtime/types` | [src/gateway.types.ts](src/gateway.types.ts) |
| `@opencrane/models-gateway-runtime/gateway-config` | [src/gateway-config.logic.ts](src/gateway-config.logic.ts) |
| `@opencrane/models-gateway-runtime/gateway-process` | [src/gateway-process.infra.ts](src/gateway-process.infra.ts) |
| `@opencrane/models-gateway-runtime/gateway-log` | [src/gateway-log.logic.ts](src/gateway-log.logic.ts) |

## Contract

- `prepareGateway` verifies the binary digest and writes the private configuration before
  returning a launch command. The caller opens the listener and launches the child process.
- `UsageCursor` tracks the bytes already read, so settlement can resume after the last complete
  usage record.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/gateway/runtime
```
