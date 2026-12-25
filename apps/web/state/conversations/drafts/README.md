# Draft messages and payment choices

Keep an unsent message with the conversation and payment source the member selected.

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

The [session](../session/chat-session.store.ts) opens the chosen draft. The
[assignment](../personal/personal-assignment.store.ts) checks whether the
member may still use the selected plan. A draft change never sends a message.

## How to run or test it

Run the [session checks](../../../src/app/features/conversations/workspace/session/README.md)
for switching assistants and the [setup checks](../../../src/app/features/conversations/workspace/welcome/README.md)
for a changed plan. Run the [upload checks](../../../src/app/features/conversations/workspace/files/README.md)
for a first attachment and a failed transfer.
