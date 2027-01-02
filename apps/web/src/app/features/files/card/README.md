# Conversation file card

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Files in the website](../README.md) › Conversation file card

**Sharing files in a conversation**

Receive an attachment → **Check its card** → Open the preview

Before opening an attachment, a member may want to know when it arrived and whether it has a
scan warning. The file card can show these details with a small preview. For a screenshot,
it also names the computer and who captured it.

## What it is responsible for

Send the full file path to the workspace when the member opens a preview.
Keep a failed thumbnail on the same card so retrying it can never open a different file.

## Main files

The [card](conversation-file-card.component.ts) prepares the labels.
The [template](conversation-file-card.component.html) decides which buttons to show.

## How it connects

When the member opens a file, the card passes its full location to the workspace, which
shows the preview.

The [thumbnail store](../../../../../state/files/preview/thumbnail.store.ts) retries the image.
The [workspace](../../conversations/workspace/README.md) opens the
[preview](../preview/README.md). Server checks access again for every download.

### Business logic

```mermaid
flowchart TD
  decision{"Did the thumbnail load?"} -->|Yes| yesPath["Show the image"]
  decision -->|No| noPath["Offer a retry"]
```

- Retrying a failed thumbnail stays on the same card, so it always refers to the same file.
- The server checks access again for every download.

## How to run or test it

Run the [Files tests](../README.md#how-to-run-or-test-it). The
[card tests](conversation-file-card.component.spec.ts) check preview and download actions.
