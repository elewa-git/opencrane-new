# Models Gateway Test Fixtures

[Models Gateway Test Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-gateway-fixture/delivery` | [test/gateway-delivery-fixture.ts](test/gateway-delivery-fixture.ts) |
| `@opencrane/models-gateway-fixture/process` | [test/test-gateway.ts](test/test-gateway.ts) |

## Contract

- `startTestGateway` launches the reviewed Gateway on temporary ports without loading an
  application and buffers just enough output to match bind messages split across writes.
- `acquireGatewayTestLock` and `gatewayFixture` coordinate local database locking and Vitest
  delivery setup, with no production callers.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-gateway
```
