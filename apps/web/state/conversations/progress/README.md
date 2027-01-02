# Waiting for an assistant reply

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Waiting for an assistant reply

**Waiting for an assistant**

Send a message → **See why the reply is waiting** → Read the reply or stop it

A quiet screen leaves people wondering whether anything is happening. This part explains why
a reply is waiting, such as a change in the computer connection, and whether it can be
stopped.

## What it is responsible for

Track changes in the computer connection without replaying old announcements.
Keep the requested stop tied to the original turn until a report or failure settles it.

## Main files

The [status reader](chat-session-status.ts) maps computer updates to
[wait reasons](chat-session-status.types.ts). The [stop request](chat-session-stop.store.ts)
checks that the active turn is still the one the member selected.

## How it connects

The workspace shows the reason and offers the Stop action.

The [session](../session/chat-session.store.ts) supplies current computer and turn information.
The [workspace](../../../src/app/features/conversations/workspace/README.md) shows
the result and offers the Stop action.

### Business logic

```mermaid
flowchart TD
  decision{"Is the selected turn still active?"} -->|Yes| yesPath["Request the stop"]
  decision -->|No| noPath["Leave other turns alone"]
```

- A stop request applies only to the turn the member selected.
- It remains tied to that turn until a report or failure settles it.
- Old connection announcements are not repeated.

## How to run or test it

Run the [wait checks](chat-session-status.spec.ts) and
[activity checks](../../../src/app/features/conversations/workspace/panel/README.md).
