# Cluster resilience tests

[Cluster resilience tests](README.md)

## Contract

- The NATS cluster and broker fixtures run solely behind local Vitest suites and are never used
  by running product code.
- Covers five-second management provisioning timeouts, uncertain reply idempotency, three-copy
  replication checks, and TLS route peer validation.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/integration/event-store/cluster
nice -n 10 npx vitest run tests/integration/event-store/cluster/test
```
