# Files in saved chat messages

Read uploaded files and rejected screenshots from an authorised conversation.

## What it is responsible for

Check each saved row before showing a file. Build the preview path from the saved name,
conversation and file id. Keep a rejected screenshot out of the attachment list.

## Main files

The [saved upload reader](saved-upload.ts) recognises a file, its scan warning and rejected captures.
The [media types](preview-media.types.ts) distinguish a PDF from formats that can run scripts.
The [attachment types](attachment.types.ts) describe the receipt, capture details and preview paths.

## How it connects

The [transcript](../../conversations/turns/README.md) supplies the checked chat rows.
The [Files panel](../workspace/README.md) reads the same records when it resolves a screenshot.
The [upload request](../uploads/README.md) uses the same Protocol scan warnings.

## How to run or test it

Run the [transcript tests](../../conversations/turns/chat-state.spec.ts) for an uploaded PDF and
a rejected screenshot. Check the [capture tests](../screenshots/screenshot-capture.store.spec.ts)
for a delayed receipt.
