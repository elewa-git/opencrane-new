# Gateway route delivery

[Gateway route delivery](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/tools-gateway-delivery` | [src/gateway-delivery.ts](src/gateway-delivery.ts) |
| `@opencrane/tools-gateway-delivery/types` | [src/gateway-delivery.types.ts](src/gateway-delivery.types.ts) |
| `@opencrane/tools-gateway-delivery/renderer` | [src/gateway-renderer.ts](src/gateway-renderer.ts) |

## Contract

- `gatewayDelivery` challenges the gateway process at a generation-specific loopback path and
  matches the reply byte for byte. A former leader cannot record another process's response.
- `renderGatewayConfiguration` produces repeatable bytes for a saved list. The process-specific
  control route stays outside the route digest.
- `prepareGatewayRoutes` refuses conflicting server identities, paths or names. Each decision
  request is bound to the saved generation and reviewed tool server.
- Callers supply the assigned gateway process and its silo through `GatewayDeliveryOptions`.
  Built-in Memory access is preserved when the tool routes change.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/tools/gateway/delivery
nice -n 10 npx vitest run libs/tools/gateway/delivery/test
```
