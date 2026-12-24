# Nightly memory tests

Run the same nightly memory scan in separate processes so that both
observe the same point in the event log.

## What it is responsible for

Pause each process after it reads the latest event position. The test
releases both and checks whether they repeat any work.

## Main files

[The child process](nightly-process.ts) opens its own PostgreSQL and NATS
connections, waits for the parent and closes both connections on exit.

## How it connects

[The nightly tests](../nightly-memory.test.ts) start the two processes.
Both call the [Ops scan](../../src/nightly-memory.ts) used in production.

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/nightly-memory.test.ts`.
