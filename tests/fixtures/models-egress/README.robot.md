# Models Egress Test Fixtures

[Models Egress Test Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-egress-fixture` | [test/egress-fixture.ts](test/egress-fixture.ts) |
| `@opencrane/models-egress-fixture/hello` | [test/egress-hello-fixture.ts](test/egress-hello-fixture.ts) |

## Contract

- `egressFixture`, `EgressScenario` and `testRelayHost` wire local NATS broker, temporary
  Gateway process, pricing, budget actor and egress relay helpers for Vitest runs.
- `clientHello` provides standalone handshake bytes with zero package imports, and neither
  module has production callers.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-egress
```
