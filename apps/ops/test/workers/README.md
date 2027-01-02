# Worker startup and recovery fixtures

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Worker startup and recovery fixtures

**Keeping background work reliable**

Start the dispatcher → **Pause or break a dependency** → Observe recovery and shutdown

Background jobs may still be running when a worker is told to stop. These test helpers start
the real dispatcher, which hands out those jobs, then pause or break something it depends
on. Tests can then check that the database and event store stay available until pending work
has stopped.

## What it is responsible for

Keep the database and event store available until pending work has stopped.
Record the order of shutdown and let a test release a paused operation.

## Main files

- [Dispatcher tests](dispatch/README.md) check startup, recovery and shutdown.
- [Registration checks](registration/README.md) verify which jobs run on a private installation.
- [Database checks](database/README.md) count connections and keep capacity for queue reads.
- [Reaction worker](reaction-worker.ts) starts the dispatcher in the test
  process with disposable PostgreSQL databases and NATS.
- [Connection authority](connection-authority.test.ts) checks which methods each
  cleanup job receives from the private credential store at startup.
- [Worker controls](worker-controls.ts) name the selected pause or failure
  and the messages exchanged with the worker.
- [Worker faults](worker-faults.ts) loads before a separate worker process
  and pauses a pull, a scan or a request to prepare gateway routes.
  A simulated watcher failure checks that private fields stay out of service logs.

## How it connects

Reaction tests run the dispatcher inside the test process, while gateway and subscription
tests load the fault controls before starting a separate worker.

[Reaction tests](dispatch/worker-reactions.test.ts) use the in-process dispatcher.
[Gateway](dispatch/worker-gateway.test.ts) and [subscription](dispatch/worker-subscriptions.test.ts)
tests load the fault controls before starting the [worker](../../src/worker.ts).

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 connection-authority.test.ts worker-reactions.test.ts`.
