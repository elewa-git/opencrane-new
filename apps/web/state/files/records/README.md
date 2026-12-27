# Files in saved chat messages

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation file requests](../README.md) › Files in saved chat messages

**Reopening a conversation with files**

Load the saved chat → **Recognise its files** → Show attachments and warnings

When someone returns to an earlier chat, its attachments should appear beside the right
messages. This part of the website reads the saved records and picks out uploaded files,
scan warnings and rejected screenshots. Each record is checked before a file is shown.

## What it is responsible for

Check each saved row before showing a file. Build the preview path from the saved name,
conversation and file id. Keep a rejected screenshot out of the attachment list.

## Main files

The [saved upload reader](saved-upload.ts) recognises a file, its scan warning and rejected captures.
The [media types](preview-media.types.ts) distinguish a PDF from formats that can run scripts.
The [attachment types](attachment.types.ts) describe the receipt, capture details and preview paths.

## How it connects

The transcript supplies the saved messages, and the Files panel reads the same records when
it needs to resolve a screenshot.

The [transcript](../../conversations/turns/README.md) supplies the checked chat rows.
The [Files panel](../workspace/README.md) reads the same records when it resolves a screenshot.
The [upload request](../uploads/README.md) uses the same Protocol scan warnings.

### Business logic

```mermaid
flowchart TD
  decision{"Was the screenshot rejected?"} -->|Yes| yesPath["Keep it out of attachments"]
  decision -->|No| noPath["Show the saved file"]
```

- A preview address is built from the saved name, conversation and file id.
- A rejected screenshot stays out of the attachment list.

## How to run or test it

Run the [transcript tests](../../conversations/turns/chat-state.spec.ts) for an uploaded PDF and
a rejected screenshot. Check the [capture tests](../screenshots/screenshot-capture.store.spec.ts)
for a delayed receipt.
