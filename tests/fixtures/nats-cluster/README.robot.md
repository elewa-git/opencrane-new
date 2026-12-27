# Temporary NATS cluster for tests

[Temporary NATS cluster for tests](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/nats-cluster-fixture` | [test/cluster-fixture.ts](test/cluster-fixture.ts) |
| `@opencrane/nats-cluster-fixture/stream` | [test/cluster-stream.ts](test/cluster-stream.ts) |

## Contract

- `waitForClusterStream` retries only a definite placement refusal, because a timeout cannot
  prove that creation failed.
- `metadataReady` reads current peer flags from the metadata leader, since followers track only
  their own link to it.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/nats-cluster
nice -n 10 npx vitest run tests/fixtures/nats-cluster/test
```
