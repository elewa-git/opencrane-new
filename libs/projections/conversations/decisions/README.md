# Decision conversation index

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Conversation projections](../README.md) › Decision conversation index

**Finding the recent chat facts needed to make a decision**

Copy chat facts from the event log → **Check that no facts are missing** → Return the facts in order

A decision about a chat should not rest on missing or outdated facts. This index finds the
recent facts without rereading a long chat from the start, and it refuses to answer when its
records are incomplete.

## Where it fits

The code that decides whether a model request may go ahead asks for the latest facts about a
chat. It uses them to make its decision, while the index only supplies the facts and does not
give permission itself.

### Business logic

```mermaid
flowchart TD
  decision{"Is the index complete up to the requested point?"} -->|Yes| accepted["Return the chat facts in order"]
  decision -->|No| other["Refuse and explain what is missing"]
```

- Facts are returned only when the index can show it has covered every saved event up to the
  requested point.
- Events from outside the chat are never returned as facts about it.

[Decision index source](src/README.md) · [Decision index tests](test/README.md) · [Technical guide](README.robot.md)
