# Rebuilding projections

Ops reads saved events to rebuild the tables that Server uses for queries.
These tests check whether rebuilding or resuming a worker changes what people see.

## What it is responsible for

Compare a rebuilt projection with the live one. Verify that an interrupted
reader can resume without skipping an event or writing a new one.

## Main files

- [Replay](replay.test.ts) checks budget totals, read credentials and OpenFGA rebuilds.
- [Conversation replay](conversation-replay.test.ts) checks the confirmation required before rebuilding chat.
- [Memory replay](memory-replay.test.ts) checks which locks and options a rebuild requires.
- [Projection reader](projection-reader.test.ts) checks when the worker can retry a read.
- [Interrupted worker](projection-worker-interruption.test.ts) checks the last saved position.

## How it connects

The [Ops replay command](../../src/replay.ts) reads NATS JetStream.
[Projections](../../../../libs/projections/main/README.md) updates PostgreSQL.
OpenFGA records the permissions that follow from the same history.

## How to run or test it

Use the [Ops test setup](../../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/replay` from the repository root.
Supply `PG_TEST_URL` to exercise the PostgreSQL cases.
