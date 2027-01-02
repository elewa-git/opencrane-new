# Earlier exchanges in private sessions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Earlier conversation exchanges](../README.md) › Earlier exchanges in private sessions

**Preparing an assistant's reply**

Build saved example messages → **Select private exchanges** → Compare text and size

Someone may ask a new question while an older reply is still arriving. These tests check
which earlier exchanges reach the assistant in a private session. A failure could mean that
it receives another person's message, partial output or the current question twice, or that
the newest whole exchanges are lost.

## What it is responsible for

Check that a later request never includes another person's message,
partial output or the current input. Keep the newest whole exchanges.

## Main files

[private-context.test.ts](private-context.test.ts) builds saved messages
and replies in a fixed order and compares the selected text and byte limit.

## How it connects

The examples use the [Event Store](../../../event-store/README.md) envelope
without connecting to a live stream. Server checks
[shared discussion replay](../../../../apps/server/test/conversations/shared/shared-child-reports.test.ts)
with its own fixtures.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/context/test/
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/shared/shared-child-reports.test.ts
```
