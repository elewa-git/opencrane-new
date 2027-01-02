# Memory timing checks

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Server test fixtures](../../README.md) › [Memory tool fixtures](../README.md) › Memory timing checks

**Checking an assistant's private Memory**

Prepare facts for a private request → **Delay a read or advance the clock** → Compare the time spent with the limit

Private Memory requests are short-lived, so slow preparation can leave too little time for
the final access checks. These helpers measure each stage and can delay one read or move a
controlled clock. A failure could mean that an expired request was accepted, a deadline was
missed or time was recorded against the wrong step.

## What it is responsible for

Use a controlled clock when testing expiry. Keep real elapsed times in the cases that
exercise a deadline. Leave permission checks and retry decisions to the services.

## Main files

- [initial-memory-timing.ts](initial-memory-timing.ts) separates setup and database delays from final access checks.
- [memory-clock.ts](memory-clock.ts) advances the clocks used by short-lived requests.
- [memory-path-timing.ts](memory-path-timing.ts) delays one read in a selected request.
- [memory-step-timing.ts](memory-step-timing.ts) tracks elapsed time by operation and stage.

## How it connects

Memory tests use the measurements to separate setup and database delays from the final
access checks.

Use the Memory and Models test stores. The clock fixture restores the original timers
when its test finishes. Avoid running two cases on the same fixture at once.

### Business logic

- Two cases should not use the same test setup at once.
- Tests that exercise a deadline keep real elapsed times.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial/history.test.ts`.
