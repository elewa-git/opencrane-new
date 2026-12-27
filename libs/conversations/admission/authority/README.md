# Turn Membership and Thread Checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation Admission](../README.md) › Turn Membership and Thread Checks

**Confirming who may start or continue a turn**

A requester asks for a pass or a new turn → **Membership and thread ownership are checked** → The caller continues or handles the refusal

Someone may leave a conversation after asking for work. Checking again stops a former member
from starting a turn there.

## Where it fits

Server code for turn credentials and the conversation bridge uses this package, as does the
Computer lifecycle library. A refusal tells them not to proceed, and a budget refusal also
identifies the spending stop behind it.

### Business logic

```mermaid
flowchart TD
  decision{"Is the requester still a member?"} -->|Yes| accepted["The remaining checks can continue"]
  decision -->|No| other["The turn is refused"]
```

- The requester must still be a member when a pass is issued or a turn starts.
- A thread stays with the same requester and conversation.
- Private work cannot reuse a thread when the session requires isolation.

[Authority checks](src/README.md) · [Technical guide](README.robot.md)
