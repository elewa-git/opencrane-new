# Welcome confirmation and recovery

Finish a saved welcome after the member leaves the page. Restore unfinished work when a worker
restarts.

## What it is responsible for

Check the saved question, answer, generation and membership. Confirm the original assistant
assignment when one exists. Record completion once and leave the answer pending after removal.

## Main files

- [welcome-completion.ts](welcome-completion.ts) verifies a saved answer and appends completion.
- [welcome-recovery.ts](welcome-recovery.ts) restores missing jobs and queues failed deliveries again.

## How it connects

[Ops](../../../../../../apps/ops/src/worker.ts) registers the handler and starts recovery.
[Handlers](../../../../../handlers/README.md) tracks delivery in PostgreSQL.
[People](../../../../../people/README.md) supplies the expected assistant identity. NATS
JetStream holds the member’s saved answer and completion.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
