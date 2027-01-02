# Sending a human message

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [Conversation state](../../README.md) › [Direct and group chat](../README.md) › Sending a human message

**Starting a conversation with colleagues**

Choose the recipients → **Send the first message** → Open the new conversation

Choosing recipients only prepares a draft, so there is still time to change the words.
Sending the first message creates the conversation and waits for access to take effect.

## What it is responsible for

Preserve the reviewed audience and original message after a lost reply.
Check the existing request before offering a retry. Keep later edits
when the member changes the draft during a send.

## Main files

[Drafts](draft.store.ts) keep text with the intended recipients.
The [sender](sending.store.ts) checks the reply against the
[original request](sending.types.ts).

## How it connects

Once the conversation exists, the direct chat page selects it for the member.

The [page](../page.store.ts) selects the conversation after creation.
[Request helpers](../requests/README.md) post the message and check
the original command if a reply is interrupted.

### Business logic

- The reviewed audience and original message are kept if a reply is lost.
- The existing request is checked before a retry is offered.
- Edits made while a message is sending remain in the draft.

## How to run or test it

Run the [draft tests](draft.store.spec.ts) with the
[direct chat checks](../README.md#how-to-run-or-test-it).
