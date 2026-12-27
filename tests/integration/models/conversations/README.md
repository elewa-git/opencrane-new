# Conversation history and shared access tests

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Integration tests](../../README.md) › [Model integration checks](../README.md) › Conversation history and shared access tests

**Keeping conversation records and shared assistant access consistent**

Message, membership and closing events are recorded → **These tests replay the events and try shared assistant calls** → A developer compares rebuilt records and refusals with the expected rules

People rely on a conversation showing who took part and when it closed. A faulty rebuild could
change that history, while a mixed-up shared pass could attribute a model call to the wrong
member.

## Where it fits

A developer or test job starts the suite after changing conversation projections or shared
assistant access. Its assertions show where behaviour differs from the expected contract.

### Business logic

```mermaid
flowchart TD
  decision{"Is a shared child making a model call?"} -->|Yes| accepted["Continue the model checks"]
  decision -->|No| other["Refuse MCP or memory use"]
```

- The first recorded close keeps its person, position and time through repeats and rebuilds.
- A team model call needs an assistant with the matching payer.

[Conversation integration tests](test/README.md) · [Technical guide](README.robot.md)
