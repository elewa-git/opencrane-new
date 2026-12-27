# Draft messages and payment choices

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Draft messages and payment choices

**Writing to an assistant**

Choose a conversation and payer → **Keep the unsent draft** → Send the message

A member may start a message, visit another chat and come back to finish it. Their words
stay with the right conversation, along with the payment source they selected.

## What it is responsible for

Save separate drafts for a new conversation and each existing one.
Keep the submitted text while a receipt is missing so that a late reply
cannot erase a newer edit.

## Main files

The [draft store](session-drafts.store.ts) remembers the message, pending trial
and the offer chosen before sending. The [draft types](session-drafts.types.ts)
keep the offer id with the choices that require one.
The [delivery store](session-delivery.store.ts) waits for a new assistant chat before
uploading a file or sending the first message. If a reply is lost, it checks for the
original message before sending it again. Revoking access clears the retry.

The [delivery contract](session-delivery.types.ts) identifies the member, assistant
and visit to which a receipt belongs.

## How it connects

The assistant session opens the matching draft and checks whether the selected plan may
still be used.

The [session](../session/chat-session.store.ts) opens the chosen draft. The
[assignment](../personal/personal-assignment.store.ts) checks whether the
member may still use the selected plan. A draft change never sends a message.

### Business logic

- Changing a draft never sends it.
- In a new assistant chat, the first message or file waits until the chat is ready.
- After a lost reply, the original message is looked up before another send, and newer edits
  are kept.
- Losing access clears the retry.

## How to run or test it

Run the [session checks](../../../src/app/features/conversations/workspace/session/README.md)
for switching assistants and the [setup checks](../../../src/app/features/conversations/workspace/welcome/README.md)
for a changed plan. Run the [upload checks](../../../src/app/features/conversations/workspace/files/README.md)
for a first attachment and a failed transfer.
