# Tool account contracts and turn preparation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Tool account contracts and turn preparation

**Preparing tool access for a chat turn**

A chat turn has selected tool servers → **Prepare servers that use personal sign-in** → The turn continues with the available servers

One expired sign-in should not cost a member every other tool. If a personal account cannot be
renewed, the remaining servers stay available for the conversation.

## Where it fits

The server's conversation bridge uses the preparation step while building a turn. It gets back
the servers that can still be used and carries on with those.

### Business logic

```mermaid
flowchart TD
  decision{"Can the personal account be renewed?"} -->|Yes| accepted["Its server stays available for the turn"]
  decision -->|No| other["The other servers remain available"]
```

- A failed personal renewal affects only the server that needs that account.
- Maintenance reports contain counts and never expose credential identities.

[Shared contracts and preparation](src/README.md) · [Technical guide](README.robot.md)
