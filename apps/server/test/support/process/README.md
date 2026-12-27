# Server process tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Server process tests

**Stopping the Server safely**

Start the Server and wait until it is ready → **Ask it to stop during an active request** → Check the request and exit result

A Server may be told to stop while someone's request is still being handled. These helpers
run it as a separate process and delay or interrupt chosen storage operations, so tests can
see what happens. A failure could mean that a request was left unresolved, a connection
stayed open or the fault no longer matched the operation it was meant to test.

## What it is responsible for

Identify the exact JetStream operations that shutdown tests need to delay or
interrupt. Refuse to run with a missing or ambiguous target so a source edit
cannot silently bypass a test.

## Main files

- [Event store timing fixture](events/README.md)

The [process helper](process.ts) uses loopback and test-only sign-in settings.
It waits for the health endpoint and exposes the listening port, captured
output, [exit result and shutdown method](process.types.ts).

[Hook targets](nats-hooks.ts) find the close expression and append signature.
[Target tests](nats-hooks.test.ts) check both brace positions and reject
missing and duplicate operations.

## How it connects

Shutdown tests use the captured output, close calls and exit result to check how the Server
stopped.

The [test hook](process-faults.ts) adds faults to the loaded
[JetStream adapter](../../../../../libs/event-store/main/src/jetstream.ts)
only in the spawned Server. [Shutdown tests](../../process/shutdown.test.ts) check
the exit status, close calls and pending requests.

### Business logic

- A test refuses to run if the operation it needs to interrupt is missing or unclear.

## How to run or test it

From the repository root with NATS available, run

```sh
nice -n 10 npm test -- apps/server/test/support/process apps/server/test/process/shutdown.test.ts
```
