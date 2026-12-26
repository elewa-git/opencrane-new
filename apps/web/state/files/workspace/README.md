# Files in the current conversation

The Files panel shows attachments for one conversation. The sender of an
upload can have different choices from another participant.

## What it is responsible for

Match saved files and screenshots to the selected chat. Check for a saved
screenshot before offering a repeat when the first reply goes missing.

## Main files

The [store](workspace-files.store.ts) follows the active conversation.
The [session contract](workspace-files.types.ts) describes which evidence
it can read and how to ask for a refresh.

## How it connects

The [workspace](../../../src/app/features/conversations/workspace/README.md)
supplies the session. Server checks every request again, including downloads
made from an older page.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it) and the
[workspace tests](../../../src/app/features/conversations/workspace/README.md#how-to-run-or-test-it).
Check that changing conversations clears the previous file choices.
