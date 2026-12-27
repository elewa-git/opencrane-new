# Conversation tool delivery

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Conversation tool delivery

**Deciding whether the assistant can be offered tools for a message**

Receive the message details → **Check the session settings** → Return the tool decision

Tools let an assistant do more than write a reply, so they should be offered only where the
session settings allow them. A member who retries a message should also get the same tool
selection as before.

## Where it fits

The server asks while preparing a chat or memory recall turn. It uses the answer to decide
whether to offer tools and which earlier choices to keep.

### Business logic

```mermaid
flowchart TD
  decision{"Is the session bound, with reviewed tools allowed?"} -->|Yes| accepted["Tools may be offered for this turn"]
  decision -->|No| other["No tools are offered for this turn"]
```

- Tools can be offered only when the session is bound and its settings allow reviewed tools.
- A retry of the same message keeps the tools already selected.

[Tool delivery source](src/README.md) · [Technical guide](README.robot.md)
