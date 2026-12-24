# Reading a conversation

Load older messages and remember the latest one visible to the member.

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

The [assistant session](../session/chat-session.store.ts) and [Direct chat](../direct/README.md)
supply their own access and selection checks. Server confirms the saved position.

## How to run or test it

Run the [read marker checks](read-marker.store.spec.ts) and
[session history checks](../../../src/app/features/conversations/workspace/session/README.md).
