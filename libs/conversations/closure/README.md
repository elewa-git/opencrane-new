# Closing a conversation

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Closing a conversation

**Ending a conversation and settling its unfinished turns**

A member asks to close a conversation → **Closure checks the member and saves the first close** → Cleanup finds turns that still need an ending

People need a retried close to return the original result. Reading the saved turns also stops
recovery from adding a second ending to the same request.

## Where it fits

The server's chat routes use the close command, and its cleanup code reads turn history to find
requests that still need an ending. The conversation list uses the group check to decide
whether to offer closure to an administrator.

### Business logic

```mermaid
flowchart TD
  decision{"Has this close already been saved?"} -->|Yes| accepted["Recover its saved position"]
  decision -->|No| other["Save the first close"]
```

- An administrator may close a group only while its creator is absent.
- A repeated close must come from the original member and concern the same conversation.

[Closure source](src/README.md) · [Technical guide](README.robot.md)
