# Memory request fixtures

Check what a caller can learn about a saved fact when its source cannot be read.

## What it is responsible for

Keep a temporary problem reading a message distinct from a refusal to share it.

## Main files

[Source outage](source-outage.ts) interrupts the message lookup for one request.
The test restores the database method afterwards.

## How it connects

[Memory history](../../../../libs/memory/history/README.md) checks access to the
conversation before using the message index in PostgreSQL. The fixture leaves
access checks, event reads and the fact lookup intact.

## How to run or test it

Run the [request tests](../memory.test.ts) with the Server test services.

```sh
nice -n 10 npx vitest run apps/server/test/memory.test.ts -t 'source outages'
```
