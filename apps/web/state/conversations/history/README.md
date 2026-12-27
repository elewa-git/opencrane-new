# Reading a conversation

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Reading a conversation

**Reading a conversation**

Open a conversation → **Load older messages** → Save the last one seen

Someone returning to a long conversation needs the earlier messages and a reliable record of
where they stopped. This part joins older pages with new arrivals and remembers the latest
message that was visible.

## What it is responsible for

Keep live updates received during a history read. Discard rows from an old
session or membership. Advance the read position only for a visible message.

## Main files

The [transcript](transcript.store.ts) keeps unconfirmed messages after rows with saved positions.
It replaces the temporary message when the corresponding saved row arrives.
The [history store](chat-history.store.ts) combines incoming rows with a
[checked page](../requests/history-page.types.ts). The [session checks](chat-history.types.ts)
keep the result with the selected conversation. The [read marker](read-marker.store.ts)
checks a lost reply before advancing again.

## How it connects

Assistant sessions and direct chats both use this history while applying their own access
checks.

The [assistant session](../session/chat-session.store.ts) and [Direct chat](../direct/README.md)
supply their own access and selection checks. Server confirms the saved position.

### Business logic

```mermaid
flowchart TD
  decision{"Was the message visible?"} -->|Yes| yesPath["Advance the read position"]
  decision -->|No| noPath["Keep the earlier position"]
```

- Messages that arrive during a history read are kept.
- Rows from an old session or membership are discarded.
- The read position moves only for a visible message, and Server confirms the saved place.

## How to run or test it

Run the [read marker checks](read-marker.store.spec.ts) and
[session history checks](../../../src/app/features/conversations/workspace/session/README.md).
