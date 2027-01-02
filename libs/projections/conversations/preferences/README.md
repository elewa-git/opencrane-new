# Conversation list preferences

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Conversation projections](../README.md) › Conversation list preferences

**Remembering which chats a member has archived and how far they have read**

Member archives or reads a chat → **Check the event and save the choice** → Chat list uses the saved choice

Someone who leaves a chat and later joins again should not have new messages hidden by an old
archive choice. Each stay in the chat has its own settings, so the member starts afresh when
they return.

## Where it fits

The conversation feed passes in each recorded choice as it reads the event log. The chat list
then uses the saved result to decide whether a chat belongs in the member's active list.

### Business logic

```mermaid
flowchart TD
  decision{"Does this event belong to this chat and pass the checks?"} -->|Yes| accepted["Save the archive choice or read position"]
  decision -->|No| other["Leave the saved settings unchanged"]
```

- Archive choices and read positions belong to one stay in a chat and do not carry over when
  the member joins again.
- A choice is saved only after checks on who owns it and what happened before it.

[Preference state source](src/README.md) · [Technical guide](README.robot.md)
