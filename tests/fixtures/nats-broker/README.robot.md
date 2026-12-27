# Disposable event store for tests

[Disposable event store for tests](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/nats-broker-fixture/types` | [test/fixture/options.types.ts](test/fixture/options.types.ts) |
| `@opencrane/nats-broker-fixture/stored-content` | [test/stored-content.ts](test/stored-content.ts) |
| `@opencrane/nats-broker-fixture` | [test/testing.ts](test/testing.ts) |

## Contract

- `natsFixture` creates the `EVENTS` stream by default. A stream creation timeout is reported
  without a retry.
- `appendEvent` saves fixture data only, so the calling test must build any projections it
  needs.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/nats-broker
nice -n 10 npx vitest run tests/fixtures/nats-broker/test
```
