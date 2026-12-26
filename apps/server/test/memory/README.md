# Memory request fixtures

Check what a caller can learn about a saved fact or maintenance run.

## What it is responsible for

Keep a temporary problem reading a message distinct from a refusal to share it.
Check that the server sets a deadline on every lookup during a maintenance read.

## Main files

- [Reading and correcting facts](facts/README.md)
- [Saving and forgetting facts](changes/README.md)
- [Maintenance permissions](maintenance/README.md)
- [Memory during a turn](context/README.md)
- [Changes made through Memory tools](delivery/README.md)
- [Dispatch and renewal](dispatch/README.md)
- [Exact recall](recall/README.md)
- [Private turn reports](reports/README.md)
- [Memory tools through Agent Gateway](mcp/README.md)
- [Memory requests](requests/README.md)
- [Memory startup](startup/README.md)
- [Private Memory tools](tools/README.md)
- [Withdrawing a fact](withdrawal/README.md)

[Examples](examples.ts) supply the expected chat mode, member role and maintenance
spending limit independently of the production schemas.
[Source outage](source-outage.ts) interrupts the message lookup for one request.
[Maintenance queries](maintenance-queries.ts) records the membership and Computer
lookups. Both fixtures leave the server's access decisions intact.

## How it connects

[Memory history](../../../../libs/memory/history/README.md) checks access to the
conversation before using the message index in PostgreSQL. The fixture leaves
access checks, event reads and the fact lookup intact.

## How to run or test it

Run the [request tests](facts/README.md) with the Server test services.

```sh
nice -n 10 npx vitest run apps/server/test/memory/facts -t 'source outages|checks group and notes readers'
```
