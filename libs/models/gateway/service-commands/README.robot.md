# Signed service commands

[Signed service commands](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-gateway-service-commands` | [src/gateway-commands.ts](src/gateway-commands.ts) |

## Contract

- `gatewayCommands` and `commandRoutes` supply request handling, while the calling app opens
  the listener. `changeBudget` checks a signed budget request before the writer considers it.
- Permission, key release and tool dispatch paths stay off the signed command port. Shared
  provider handling is limited to verification here, and only Approver may release a key.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/gateway/service-commands
```
