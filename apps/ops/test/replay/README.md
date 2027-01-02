# Rebuilding projections

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Background workers](../../README.md) › [Background worker tests](../README.md) › Rebuilding projections

**Checking rebuilt tables**

Saved events are read again → **Tests compare rebuilt tables** → Differences show a fault

Operators can rebuild the tables behind people's screens from saved events. These tests
check that a rebuilt table matches the live one and that an interrupted reader misses
nothing. A failure could mean people see different totals, permissions or conversations
after a rebuild.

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

The tests also check the confirmation needed before rebuilding chat and the locks and
options needed for Memory. Rebuilt permissions are checked as well as the tables that Server
reads.

The [Ops replay command](../../src/replay.ts) reads NATS JetStream.
[Projections](../../../../libs/projections/main/README.md) updates PostgreSQL.
OpenFGA records the permissions that follow from the same history.

## How to run or test it

Use the [Ops test setup](../../README.md) and run
`nice -n 10 npx vitest run apps/ops/test/replay` from the repository root.
Supply `PG_TEST_URL` to exercise the PostgreSQL cases.
