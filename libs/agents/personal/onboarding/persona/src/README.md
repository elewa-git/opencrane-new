# Personal assistant instructions

Turn four survey answers into a draft and supply only the version the member approved to an
eligible personal chat.

## What it is responsible for

Check the size and characters of a draft, the identity of the personal assistant and the
member’s current access. Leave approval and revision writes to the survey commands.

## Main files

- [persona.ts](persona.ts) labels the saved answers and checks the resulting text.
- [Reader inputs](approved-persona.types.ts) describe access and identity for one turn.
- [approved-persona.ts](approved-persona.ts) checks ownership and supplies the approved revision.

## How it connects

[Survey commands](../../survey/README.md) request the draft. The [Server chat
bridge](../../../../../../apps/server/src/chat/turns/bridge-conversation.ts) requests approved
text when a personal turn starts. Both use [saved progress](../../main/README.md) in the event
store.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.
