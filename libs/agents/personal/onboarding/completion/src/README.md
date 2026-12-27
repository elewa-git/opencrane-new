# Welcome confirmation and recovery

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Agents](../../../../README.md) › [Personal agents](../../../README.md) › [Personal onboarding](../../README.md) › [Welcome confirmation and recovery](../README.md) › Source

**Joining an organisation**

Find the saved answer → **Verify it and the member** → Mark the welcome as complete

Members can leave the page as soon as their welcome answer is saved. This code finishes the
job for them by checking the answer and recording completion. After a worker restart, it
restores missing jobs and queues failed deliveries again.

## What it is responsible for

Check the saved question, answer, generation and membership. Confirm the original assistant
assignment when one exists. Record completion once and leave the answer pending after removal.

## Main files

- [welcome-completion.ts](welcome-completion.ts) verifies a saved answer and appends completion.
- [welcome-recovery.ts](welcome-recovery.ts) restores missing jobs and queues failed deliveries again.

## How it connects

Ops registers the handler and starts recovery, while PostgreSQL keeps track of each
delivery.

[Ops](../../../../../../apps/ops/src/worker.ts) registers the handler and starts recovery.
[Handlers](../../../../../handlers/README.md) tracks delivery in PostgreSQL.
[People](../../../../../people/README.md) supplies the expected assistant identity. NATS
JetStream holds the member’s saved answer and completion.

### Business logic

```mermaid
flowchart TD
  decision{"Still a member?"} -->|Yes| yesPath["Continue the checks"]
  decision -->|No| noPath["Leave the answer pending"]
```

- The saved question, answer, generation, membership and any original assistant assignment
  are checked first.
- Completion is recorded once, and a removed member's answer stays pending.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
