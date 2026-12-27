# Files in the current conversation

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation file requests](../README.md) › Files in the current conversation

**Finding files in a conversation**

Open a conversation → **List its files** → Preview or download one

A busy chat can hold uploads, screenshots and files made by an assistant. The Files panel
gathers those belonging to the open conversation. Someone who uploaded a file may have
different choices from another participant.

## What it is responsible for

Match saved files and screenshots to the selected chat. Check for a saved
screenshot before offering a repeat when the first reply goes missing.

## Main files

The [store](workspace-files.store.ts) follows the active conversation.
The [session contract](workspace-files.types.ts) describes which evidence
it can read and how to ask for a refresh.

## How it connects

The conversation workspace supplies the current chat and its saved evidence, which the panel
uses to decide what to show and when to ask for a refresh.

The [workspace](../../../src/app/features/conversations/workspace/README.md)
supplies the session. Server checks every request again, including downloads
made from an older page.

### Business logic

```mermaid
flowchart TD
  decision{"Was the missing screenshot saved?"} -->|Yes| yesPath["Show the saved file"]
  decision -->|No| noPath["Offer a repeat"]
```

- When a screenshot reply goes missing, the panel looks for a saved copy before offering a
  repeat.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it) and the
[workspace tests](../../../src/app/features/conversations/workspace/README.md#how-to-run-or-test-it).
Check that changing conversations clears the previous file choices.
