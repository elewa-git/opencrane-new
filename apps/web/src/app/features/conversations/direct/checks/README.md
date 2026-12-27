# Direct chat across page changes

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Direct and group chat](../README.md) › Direct chat across page changes

**Checking direct chat**

Open a conversation → **Switch before replies arrive** → Confirm the right chat shows

People change chats, lose their connection or sign out while messages are still loading.
These tests recreate those moments with browser events and controlled replies. The examples
check that a late answer stays out of the wrong conversation.

## What it is responsible for

Exercise the screen through browser events and controlled replies.
Leave single-store cases with the corresponding state tests.

## Main files

[Participants](direct-chat-participants.spec.ts) covers membership changes.
[Recovery](direct-chat-recovery.spec.ts) covers reconnects and drafts.
[Visit changes](direct-chat-lifetime.spec.ts) holds replies across navigation
and sign-out.

## How it connects

Contributors run these checks when changing the direct chat page. A failure could mean that
a member sees messages from another chat, loses a draft after reconnecting or sees an
outdated participant list. Cases involving a single store belong with the state tests.

The [page](../direct-chat.component.ts) uses the
[direct chat fixture](../../../../../../test/support/conversations/direct/direct-chat-fixture.ts)
for known people and conversations. The [page store](../../../../../../state/conversations/direct/page.store.ts)
checks that replies still belong to the current visit.

## How to run or test it

Run the [direct chat checks](../README.md#how-to-run-or-test-it).
Include a switch to another chat while the first read is pending.
