# Conversation history summary

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Conversation history](../README.md) › Conversation history summary

**Summarising a conversation from its recorded events**

Read the recorded events → **Note messages, turns and closure** → Return the facts requested

A member who retries a message or reconnects expects the conversation to carry on from the
right place. The summary keeps track of the original message, the latest person to write and
whether the chat has closed.

## Where it fits

The server asks for a summary when it prepares a turn, resumes a report or checks a stop
request. It uses the copy it receives to decide what should happen next.

### Business logic

```mermaid
flowchart TD
  decision{"Are only the command facts needed?"} -->|Yes| accepted["Return them even if memory facts cannot be read"]
  decision -->|No| other["Check the memory evidence and return the full chat facts"]
```

- A retry keeps the position of the first posting, so it still points to the original message.
- A turn ended by closing the conversation is kept distinct from one the computer finished.

[Conversation summary sources](src/README.md) · [Technical guide](README.robot.md)
