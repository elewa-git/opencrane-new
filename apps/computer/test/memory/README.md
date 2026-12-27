# Personal Memory

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Personal Memory

**Checking personal Memory**

Authorise a private turn → **Read or write a fact** → Check the journal and reply

An assistant can recall or save private facts for someone during an authorised turn. These
tests check that each fact stays in the correct journal and travels through the gateway. A
failure could place a fact in the wrong journal or leave access open after the turn ends.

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

Maintainers use these results to check the private Memory code, including the gateway's
reply to each read or write.

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/memory
```
