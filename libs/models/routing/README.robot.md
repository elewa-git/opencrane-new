# Model routing

[Model routing](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-routing` | [src/routing.ts](src/routing.ts) |

## Contract

- `modelGatewayRequest` keeps the proxy's output bound and builds headers solely from the live
  thread grant.
- `taskRouting` reads only a routing hint. Models must still verify both passes and check the
  saved payer.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/routing
nice -n 10 npx vitest run libs/models/routing/test
```
