# Exact recall

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Exact recall

**Answering with saved facts**

Request a saved fact → **Check it against its history** → Deliver the permitted reply

A recalled answer is easier to trust when its source can still be read. These tests compare
recalled facts with their saved history, then check the proof and delivery of a permitted
reply. A failure could mean that an answer has lost the link to its source, or that its
proof does not match the facts returned.

## What it is responsible for

Compare recalled facts with saved history and check the proof and delivery of a permitted
reply.

## Main files

- [memory-recall-proof.test.ts](memory-recall-proof.test.ts)
- [recall-references.test.ts](recall-references.test.ts)
- [recall-backend-delivery.test.ts](recall-backend-delivery.test.ts)

## How it connects

Shared Memory fixtures provide the saved facts and the local gateway callers that request
them.

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/recall
```
