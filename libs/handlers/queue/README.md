# Handler job queue

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Handlers](../README.md) › Handler job queue

**Reacting to saved events**

An event is saved → **Its handler jobs are queued and run in order** → Receipts are saved with the results

Later events must not overtake a failed job. Otherwise a handler could act on a conversation
change before the change that came first.

## Where it fits

The Ops worker uses this runtime to process registered handler jobs, and the dispatcher uses it
to queue jobs for each saved event. Failed jobs stay visible until a replay succeeds.

### Business logic

```mermaid
flowchart TD
  decision{"Did the attempt abort?"} -->|Yes| accepted["Roll back its database changes"]
  decision -->|No| other["Save the changes with a receipt"]
```

- A failed job holds back later events until it succeeds.
- Conversation creation and participation changes stay in event order across their two streams.

[Queue runtime](src/README.md) · [Technical guide](README.robot.md)
