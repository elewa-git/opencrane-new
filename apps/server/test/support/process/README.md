# Server process test hooks

Test what happens to an active request when the operating system asks Server to stop.

## What it is responsible for

Identify the exact JetStream operations that shutdown tests need to delay or
interrupt. Refuse to run with a missing or ambiguous target so a source edit
cannot silently bypass a test.

## Main files

[Hook targets](nats-hooks.ts) find the close expression and append signature.
[Target tests](nats-hooks.test.ts) check both brace positions and reject
missing and duplicate operations.

## How it connects

The [test process](../process-faults.ts) adds faults to the loaded
[JetStream adapter](../../../../../libs/event-store/main/src/jetstream.ts)
only in the spawned Server. [Shutdown tests](../../shutdown.test.ts) check
the exit status, close calls and pending requests.

## How to run or test it

From the repository root with NATS available, run

```sh
nice -n 10 npm test -- apps/server/test/support/process apps/server/test/shutdown.test.ts
```
