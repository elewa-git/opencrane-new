# Memory timing checks

Measure how long the Server and gateway spend preparing facts and checking access.

## What it is responsible for

Use a controlled clock when testing expiry. Keep real elapsed times in the cases that
exercise a deadline. Leave permission checks and retry decisions to the services.

## Main files

- [initial-memory-timing.ts](initial-memory-timing.ts) separates setup and database delays from final access checks.
- [memory-clock.ts](memory-clock.ts) advances the clocks used by short-lived requests.
- [memory-path-timing.ts](memory-path-timing.ts) delays one read in a selected request.
- [memory-step-timing.ts](memory-step-timing.ts) tracks elapsed time by operation and stage.

## How it connects

Use the Memory and Models test stores. The clock fixture restores the original timers
when its test finishes. Avoid running two cases on the same fixture at once.

## How to run or test it

With the [Server test services](../../../README.md) running, use
`nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial/history.test.ts`.
