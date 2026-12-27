# Visible Conversation History

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation history](../README.md) › Visible Conversation History

**Showing members their conversations and past messages**

A member opens the chat list or a conversation → **Permitted fields, messages and summaries are selected** → Server returns the prepared view

Saved records contain access references that members should not see. Selecting each displayed
field explicitly keeps those references private.

## Where it fits

The server's conversation list uses the display and summary helpers to prepare titles, statuses
and chat fields. Its live history code uses the paging helpers to prepare rows for a member.

### Business logic

```mermaid
flowchart TD
  decision{"Does the message text need the saved record?"} -->|Yes| accepted["Text is read from the conversation record"]
  decision -->|No| other["Display uses the selected event fields"]
```

- A history page is limited to the member's current join.
- List titles and statuses use only messages visible since the member joined.
- Lost output must match the turn before that turn is marked as lost.

[History views](src/README.md) · [Technical guide](README.robot.md)
