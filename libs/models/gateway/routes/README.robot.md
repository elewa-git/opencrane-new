# Provider and web relay routes

[Provider and web relay routes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-gateway-routes/egress` | [src/egress-gateway.ts](src/egress-gateway.ts) |
| `@opencrane/models-gateway-routes/providers` | [src/provider-gateway.ts](src/provider-gateway.ts) |

## Contract

- `providerGatewayRoutes` uses the provider’s own key header only after the signed
  administrator check succeeds. Ordinary model traffic keeps its own authority.
- These functions prepare configuration and start no network listeners. The returned routes
  alone grant no permission to dispatch.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/gateway/routes
```
