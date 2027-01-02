# Single event reads

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Event Store](../../README.md) › [Event history reads](../README.md) › Single event reads

**Confirming one recorded fact before acting on it**

A caller needs one known or first event → **The library reads and returns that event** → The caller uses the recorded fact in its own task

Some decisions depend on exactly how something was created. Reading the wrong record could tie
a person's conversation or grant to the wrong starting facts.

## Where it fits

Private session code in Conversations reads the first event of a history. It gets back the
creation record or a refusal and uses that result in its session work.

### Business logic

```mermaid
flowchart TD
  decision{"Is the creation position saved?"} -->|Yes| accepted["Recheck the event at that position"]
  decision -->|No| other["Find the first event and save its position"]
```

- A creation event must match the expected silo and type
- A creation record is immutable, so later reads must find the same event

[Single event source](src/README.md) · [Single event tests](test/README.md) · [Technical guide](README.robot.md)
