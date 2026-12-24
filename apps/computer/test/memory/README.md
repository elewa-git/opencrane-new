# Personal Memory

Keep private facts in the correct journal and route reads and writes through the gateway.

## What it is responsible for

A private tool can use the authorised journal only during its turn. The native checks also
cover the gateway reply.

## Main files

- [Personal memory journal](personal-memory-journal.test.ts)
- [Personal memory turn](personal-memory-turn.test.ts)
- [Private recall call](private-recall-call.test.ts)
- [Private write call](private-write-call.test.ts)

Local helpers include [recall-proxy-fixture.ts](recall-proxy-fixture.ts).

## How it connects

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/memory
```
