# Waiting for an assistant reply

Explain why a conversation is waiting and whether its current reply can be stopped.

## What it is responsible for

Track changes in the computer connection without replaying old announcements.
Keep the requested stop tied to the original turn until a report or failure settles it.

## Main files

The [status reader](chat-session-status.ts) maps computer updates to
[wait reasons](chat-session-status.types.ts). The [stop request](chat-session-stop.store.ts)
checks that the active turn is still the one the member selected.

## How it connects

The [session](../session/chat-session.store.ts) supplies current computer and turn information.
The [workspace](../../../src/app/features/conversations/workspace/README.md) shows
the result and offers the Stop action.

## How to run or test it

Run the [wait checks](chat-session-status.spec.ts) and
[activity checks](../../../src/app/features/conversations/workspace/panel/README.md).
