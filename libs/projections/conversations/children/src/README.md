# Updating the side conversation index

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Projections](../../../README.md) › [Conversation projections](../../README.md) › [Unfinished side conversations](../README.md) › Updating the side conversation index

**Starting a side conversation**

Save the request → **Update its waiting state** → Find it for recovery

A side conversation may be waiting for confirmation or stopped after a failed attempt. This
code remembers which saved event belongs to that request. Recovery can then check the right
record before anything resumes.

## What it is responsible for

Remember which saved event to check before resuming an unfinished request.

## Main files

[Child requests](child-requests.ts) prepares the table and applies requests,
failures, retries and activations in the order the worker reads them.

## How it connects

The background worker supplies each change and its position in the saved history. Shared
event checks confirm who wrote the change and which request it refers to.

[Event definitions](../../../../events/conversations/children/README.md)
check the writer and references. The [runner](../../../main/src/runner.ts)
supplies the transaction and position for each change.

### Business logic

```mermaid
flowchart TD
  decision{"Does the activation match?"} -->|Yes| yesPath["Remove the finished request"]
  decision -->|No| noPath["Keep the request available"]
```

- Requests, failures, retries and activations are applied in the order the worker reads
  them.
- A matching retry clears the recorded failure, while a matching activation removes the
  finished request.

## How to run or test it

Follow the [database test instructions](../README.md#how-to-run-or-test-it).
