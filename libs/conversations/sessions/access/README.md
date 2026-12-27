# Private chat access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Chat sessions](../README.md) › Private chat access

**Controlling who can use a private conversation**

Someone asks to open or change a chat → **Their identity and current access are checked** → The caller proceeds only if access is confirmed

Two colleagues can use the same assistant without seeing each other's private chats. Someone
removed from a group also loses access to its assistant, even if the removal arrives during the
check.

## Where it fits

The chat server calls these checks when it lists conversations and prepares turn credentials,
and routine preparation uses them too. The result decides whether the caller may continue with
that session.

### Business logic

```mermaid
flowchart TD
  decision{"Is this the original requester with current access?"} -->|Yes| accepted["The private chat can be used"]
  decision -->|No| other["The private chat stays closed"]
```

- Only the original requester may use a private chat with a group assistant, and they must
  still have access to that assistant.
- Every chat needs its own requester check, even when several use the same assistant.
- Member chat requests cannot use identifiers reserved for private routines or worker
  preparation.

[Session access checks](src/README.md) · [Technical guide](README.robot.md)
