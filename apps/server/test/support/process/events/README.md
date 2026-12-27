# Event store timing fixture

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Server process tests](../README.md) › Event store timing fixture

**Checking safe retries**

Create an empty private event stream → **Shorten its duplicate window** → Retry after the window has passed

When a request is retried, the event store recognises repeats for a limited time. This
fixture shortens that period so a test can reach its end after a brief, controlled wait. A
failure could mean that the timing was changed on a stream already holding events, which
would make the retry result unreliable.

## What it is responsible for

Create a private event stream and shorten its duplicate window only while the stream is
empty.

## Main files

- [duplicate-window.ts](duplicate-window.ts)

## How it connects

Retry tests use the shortened window, and the Server process tests check that the fixture
refuses a populated stream.

[Server process tests](../../../process/README.md) check that the fixture refuses a
populated stream.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/duplicate-window.test.ts
```
