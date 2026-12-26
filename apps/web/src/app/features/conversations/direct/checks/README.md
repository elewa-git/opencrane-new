# Direct chat across page changes

A member can change conversations, reconnect or sign out before a read
finishes. Check that each reply still belongs to the visible conversation.

## What it is responsible for

Exercise the screen through browser events and controlled replies.
Leave single-store cases with the corresponding state tests.

## Main files

[Participants](direct-chat-participants.spec.ts) covers membership changes.
[Recovery](direct-chat-recovery.spec.ts) covers reconnects and drafts.
[Visit changes](direct-chat-lifetime.spec.ts) holds replies across navigation
and sign-out.

## How it connects

The [page](../direct-chat.component.ts) uses the
[direct chat fixture](../../../../../../test/support/conversations/direct/direct-chat-fixture.ts)
for known people and conversations. The [page store](../../../../../../state/conversations/direct/page.store.ts)
checks that replies still belong to the current visit.

## How to run or test it

Run the [direct chat checks](../README.md#how-to-run-or-test-it).
Include a switch to another chat while the first read is pending.
