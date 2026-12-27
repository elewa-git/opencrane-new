# Provider Draining and Turn Admission

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model Provider Operations](../README.md) › Provider Draining and Turn Admission

**Pausing a model connection and checking whether queued work can use it**

Ask to pause a connection or start queued work → **Check saved model choices, pauses and who pays** → Save the pause or report whether work can start

An administrator may need to stop new work from using a connection. Members waiting for a reply
also need their work to use the right model and be charged to the right payer. Both answers
come from the saved history, so a later change of payer does not alter who pays for work
already queued.

## Where it fits

Administrators ask when they pause a connection, cancel a pause or check its status.
Conversations and routines ask before starting a member's work. They use the answer to start
the work, hold it back or identify who pays.

### Business logic

```mermaid
flowchart TD
  decision{"Did access or the managed calls setting change during a pause request?"} -->|Yes| accepted["Refuse the out-of-date request"]
  decision -->|No| other["Save the pause or cancellation"]
```

- Managed model calls stay off until the saved history shows they were turned on.
- Queued work keeps the payer that applied when it joined the queue.

[Drain and admission modules](src/README.md) · [Technical guide](README.robot.md)
