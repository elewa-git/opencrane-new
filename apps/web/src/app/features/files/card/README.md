# Conversation file card

Each attachment in a chat can show a preview, a scan warning and the time
the file arrived. A screenshot also identifies the computer and who captured it.

## What it is responsible for

Send the full file path to the workspace when the member opens a preview.
Keep a failed thumbnail on the same card so retrying it can never open a different file.

## Main files

The [card](conversation-file-card.component.ts) prepares the labels.
The [template](conversation-file-card.component.html) decides which buttons to show.

## How it connects

The [thumbnail store](../../../../../state/files/preview/thumbnail.store.ts) retries the image.
The [workspace](../../conversations/workspace/README.md) opens the
[preview](../preview/README.md). Server checks access again for every download.

## How to run or test it

Run the [Files tests](../README.md#how-to-run-or-test-it). The
[card tests](conversation-file-card.component.spec.ts) check preview and download actions.
