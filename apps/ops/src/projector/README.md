# Live table updates

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Workers and operator commands](../README.md) › Live table updates

**Keeping screens up to date**

A change is saved → **The projector updates its table** → The server reads the table

People expect a list or total to reflect recent changes. A projector reads each saved event
and updates a table that the server can query. After an interruption it carries on from its
saved position.

## What it is responsible for

Retry a brief interruption while acquiring events. Stop on cancellation
or if the projection itself fails. This keeps a failed table update visible
to the operator.

## Main files

- [Table selection](selection.ts) uses the [worker settings](selection.types.ts)
  to choose a main table. It leaves Memory off when the keys are unavailable.
- [Projector startup](startup.ts) includes the
  [profile index](../../../../libs/projections/connections/profiles/README.md)
  and the [add-on request list](../../../../libs/projections/tools/addons/README.md)
  in the tool catalogue worker and the
  [child request index](../../../../libs/projections/conversations/children/README.md)
  in the conversations worker. It prepares the selected tables and polls
  them in the order in which the worker initialised them.
- [Startup inputs](startup.types.ts) describe the database and shutdown
  signal the worker supplies.
- [Projection reader](projection-reader.ts) gives each live read a recovery
  policy and reports when the worker has run out of attempts.

## How it connects

The worker chooses which tables to run and supplies the database, event log and shutdown
signal, while offline replay stays separate.

The [worker](../worker.ts) supplies the mode, database,
event log and shutdown signal. [Handlers](../../../../libs/handlers/recovery/README.md)
identifies read failures. [Projections](../../../../libs/projections/main/src/README.md)
owns table writes and checkpoints. [Offline replay](../replay.ts) stays separate.

### Business logic

```mermaid
flowchart TD
  decision{"Did only the event read fail?"} -->|Yes| yesPath["Retry up to the set limit"]
  decision -->|No| noPath["Stop and show the failure"]
```

- A brief interruption while acquiring events is retried, up to a set number of attempts.
- Cancellation stops the projector.
- A failed table update also stops the projector, so the operator can see the fault.
- Memory stays off when its keys are unavailable.
- Tables are polled in the order in which the worker prepared them.

## How to run or test it

Run [the startup tests](../../test/projector/README.md) without external services.
With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/replay/projection-`.
