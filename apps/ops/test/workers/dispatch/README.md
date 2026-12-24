# Dispatcher tests

Check that workers start once their subscriptions agree with the saved
configuration, resume interrupted work and release their connections.

## What it is responsible for

Interrupt reads and gateway publication at chosen points. Check which
events the worker has acknowledged and whether it can safely continue.
Exercise the nightly scan and connection cleanup in the same process
as the dispatcher.

## Main files

- [Connection examples](connections.ts) pin the events used by the cleanup tests.
- [Process helpers](process.ts) write a test key and wait for the worker to stop.
- [Subscriptions](worker-subscriptions.test.ts) check whether a worker
  may start scanning private connections.
- [Gateway publication](worker-gateway.test.ts) checks how workers and
  the gateway share a database lock and recover from a lost connection.
- [Reactions](worker-reactions.test.ts) check the jobs and events that
  remain when the dispatcher restarts.

## How it connects

The [worker fixtures](../README.md) start the [dispatcher](../../../src/worker.ts)
and supply an isolated event log and databases. [Memory](../../memory/README.md)
also checks the result of a nightly scan separately.

## How to run or test it

With the [Ops test services](../../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/workers/dispatch/`.
