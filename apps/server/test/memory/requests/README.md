# Memory requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Memory requests

**Managing saved facts**

Send a Memory request → **Check access and input** → Return a result or safe refusal

Someone saving a fact may lack access, send invalid details or clash with another change.
Each problem needs its own clear reply so the caller knows what went wrong. If these tests
fail, a conflict could look like a permission problem, or a refusal could reveal more than
it should.

## What it is responsible for

Check how the server distinguishes access refusals, invalid input and conflicts when a
member writes a fact.

## Main files

- [initial-memory-refusal.test.ts](initial-memory-refusal.test.ts)
- [memory-http-errors.test.ts](memory-http-errors.test.ts) covers command paths and safe refusals.
- [memory-invalidation.test.ts](memory-invalidation.test.ts)

## How it connects

Memory routes check the session before passing a request to the configured services, and a
related test checks the write queue with a controlled clock.

[Memory routes](../../../src/memory/README.md) check the session and pass the request to the
configured Memory services. [Write admission](../../../../../libs/memory/write-admission/test/README.md)
checks the queue with a controlled clock.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/requests
```
