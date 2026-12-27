# Memory requests

Exercise the public replies to a request for saved facts.

## What it is responsible for

Check how the server distinguishes access refusals, invalid input and conflicts when a
member writes a fact.

## Main files

- [initial-memory-refusal.test.ts](initial-memory-refusal.test.ts)
- [memory-http-errors.test.ts](memory-http-errors.test.ts) covers command paths and safe refusals.
- [memory-invalidation.test.ts](memory-invalidation.test.ts)

## How it connects

[Memory routes](../../../src/memory/README.md) check the session and pass the request to the
configured Memory services. [Write admission](../../../../../libs/memory/write-admission/test/README.md)
checks the queue with a controlled clock.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/requests
```
