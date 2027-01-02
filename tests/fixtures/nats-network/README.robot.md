# Test credentials and network ports

[Test credentials and network ports](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/nats-network-fixture/certificates` | [test/certificates.ts](test/certificates.ts) |
| `@opencrane/nats-network-fixture/budget` | [test/fixture/budget.ts](test/fixture/budget.ts) |
| `@opencrane/nats-network-fixture/ports` | [test/ports.ts](test/ports.ts) |

## Contract

- `budgetRole` uses one identity for the certificate, NKey file, event prefix and private reply
  inbox.
- Port selection leaves 25100 and 25200 for secondary dev stacks, and 32768 upwards for
  clients.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/nats-network
nice -n 10 npx vitest run tests/fixtures/nats-network/test
```
