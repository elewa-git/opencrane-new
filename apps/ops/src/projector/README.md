# Live table updates

A projector reads the event log and updates a table that the server can query.
It resumes from the saved position when a read is interrupted.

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

The [worker](../worker.ts) supplies the mode, database,
event log and shutdown signal. [Handlers](../../../../libs/handlers/recovery/README.md)
identifies read failures. [Projections](../../../../libs/projections/main/src/README.md)
owns table writes and checkpoints. [Offline replay](../replay.ts) stays separate.

## How to run or test it

Run [the startup tests](../../test/projector/README.md) without external services.
With the [Ops test services](../../README.md) ready, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/replay/projection-`.
