# Exact recall

Check whether a recalled answer still has a readable source.

## What it is responsible for

Compare recalled facts with saved history and check the proof and delivery of a permitted
reply.

## Main files

- [memory-recall-proof.test.ts](memory-recall-proof.test.ts)
- [recall-references.test.ts](recall-references.test.ts)
- [recall-backend-delivery.test.ts](recall-backend-delivery.test.ts)

## How it connects

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/recall
```
