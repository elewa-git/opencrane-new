# Conversation session settings

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Conversation events](../README.md) › Conversation session settings

**Preparing the right context for an assistant's next reply**

A conversation turn is admitted → **Choose its process, context and tools** → The Computer prepares the session with those settings

Shared and private conversations need different background material. The right choice helps
stop a member's private exchanges appearing in a shared reply.

## Where it fits

The Computer's Codex configuration code uses the session choices for an admitted turn. It
receives process, context and tool settings and uses them to configure the session.

### Business logic

```mermaid
flowchart TD
  decision{"Can the next reply reuse this process?"} -->|Yes| accepted["Keep the thread available"]
  decision -->|No| other["Close it after this turn"]
```

- A shared session receives only material shared with its participants.
- An unattended turn receives only the input prepared for that turn.

[Session choices](src/README.md) · [Session setting checks](test/README.md) · [Technical guide](README.robot.md)
