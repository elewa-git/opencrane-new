# Conversation evidence for decisions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Model decision support](../README.md) › Conversation evidence for decisions

**Checking a model request against its saved conversation**

A model request needs a decision → **Relevant conversation events are read and checked against the log** → The models library uses the evidence in its decision

A decision about who pays or what was approved depends on the full saved history. Incomplete
history leads to a refusal of that attempt, and a later request can use the finished summary.

## Where it fits

The models library asks for conversation history while handling a decision. It receives checked
events or a summary of payer and approval facts, which inform the outcome.

### Business logic

```mermaid
flowchart TD
  decision{"Is the summary complete?"} -->|Yes| accepted["Use history up to the captured position"]
  decision -->|No| other["Refuse this attempt and catch up in the background"]
```

- A decision uses only events saved before it began.
- Requests for the same conversation share one pending background read.

[Conversation reading and summaries](src/README.md) · [Catch-up and deadline tests](test/README.md) · [Technical guide](README.robot.md)
