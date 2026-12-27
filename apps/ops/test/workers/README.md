# Worker startup and recovery fixtures

Start a real Ops dispatcher and let a test stop one of its dependencies at
a chosen point. Tests can then observe exactly when the worker shuts down.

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

[Reaction tests](dispatch/worker-reactions.test.ts) use the in-process dispatcher.
[Gateway](dispatch/worker-gateway.test.ts) and [subscription](dispatch/worker-subscriptions.test.ts)
tests load the fault controls before starting the [worker](../../src/worker.ts).

## How to run or test it

With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 connection-authority.test.ts worker-reactions.test.ts`.
