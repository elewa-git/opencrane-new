# Conversation participation and access

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Conversations](../README.md) › Conversation participation and access

**Checking who can read, post in or follow a conversation**

Identify the signed-in member → **Check membership and permission** → Return the access result

People join and leave conversations, and their access must follow those changes. These checks
help keep messages from people who have been removed and show each reader only the history they
may see.

## Where it fits

The server asks when a member opens a chat, posts a message or follows live updates. It uses
the answer to continue, refuse the request or report that an access change is still being
applied.

### Business logic

```mermaid
flowchart TD
  decision{"Is the person a current member with permission?"} -->|Yes| accepted["Continue with the history they may see"]
  decision -->|No| other["Refuse, or report that access is still updating"]
```

- A member needs both current membership and permission, and an inactive member is refused even
  while permissions are catching up.
- Someone who was removed and later rejoined can read only from their first join after that
  removal.

[Participation and access sources](src/README.md) · [Technical guide](README.robot.md)
