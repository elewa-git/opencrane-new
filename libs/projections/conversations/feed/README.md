# Conversations feed projection

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Conversation projections](../README.md) › Conversations feed projection

**Preparing the chat history and conversation lists that people read**

Read events from the log → **Keep only what may appear in chat** → Show the history and chat lists

Members need to see their messages without internal records mixed in. They can open a long chat
at its newest messages and page back, without waiting for the whole history to load.

## Where it fits

The chat server asks for messages and open conversations to show to members. Administrators can
also rebuild these records from the event log when the saved copy needs replacing.

### Business logic

```mermaid
flowchart TD
  decision{"May this event appear in chat?"} -->|Yes| accepted["Add it to the readable history"]
  decision -->|No| other["Keep it out of the readable history"]
```

- Internal records stay out of the chat that members read.
- Automated output stops changing in the chat history once the conversation closes.

[Feed projection source](src/README.md) · [Feed projection tests](test/README.md) · [Technical guide](README.robot.md)
