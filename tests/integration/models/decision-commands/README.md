# Private model command tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Private model command tests

**Passing recorded model decisions to budget and settlement handling**

A saved event is referenced by a private command or queue delivery → **These tests examine its route, signature and forwarded fields** → A developer checks the reply, shutdown behaviour or visible failure

Settlement must use the charge already recorded for the work. Trusting an amount supplied by a
caller could charge the wrong sum.

## Where it fits

A developer or test job runs these scenarios when private routes or settlement delivery change.
Failed assertions point to a misplaced command, altered reference or hidden error.

### Business logic

```mermaid
flowchart TD
  decision{"Did Budget settle the delivery?"} -->|Yes| accepted["Queue writes the receipt"]
  decision -->|No| other["Failure stays visible to the queue"]
```

- Only the saved event can specify a charge.
- A failed settlement stays visible to the queue.

[Decision command integration tests](test/README.md) · [Technical guide](README.robot.md)
