# Budget stop tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Budget stop tests

**Stopping affected work at a spending limit and explaining the reason**

A spending limit refuses further work → **These tests follow the saved stop into turns, queued messages and replies** → A developer checks that only affected work remains stopped

People need to know which limit ended their turn. If a stop reaches too far, unrelated work
halts, and if it is forgotten after recovery, queued messages could resume against an exhausted
budget.

## Where it fits

A developer working on spending limits or stop handling starts the suite through Vitest. It
returns results for the saved stop, its reach and the wording shown in replies.

### Business logic

```mermaid
flowchart TD
  decision{"Has the conversation index passed the stop?"} -->|Yes| accepted["Record affected unfinished turns"]
  decision -->|No| other["Retry later"]
```

- A stop affects only work within its scope and saved before it
- Reaching a ceiling exactly is allowed, while an attempt beyond it triggers the stop

[Stop reach, reasons and recovery](test/README.md) · [Technical guide](README.robot.md)
