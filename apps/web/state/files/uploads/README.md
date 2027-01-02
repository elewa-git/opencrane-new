# Files attached to a message

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation file requests](../README.md) › Files attached to a message

**Sending a message with attachments**

Pick several files → **Upload and track each** → Send the message

Someone may attach three documents to one message and change their mind about one of them.
The message composer shows progress for each file in the order it was chosen. It waits for
the conversation to record each delivery before the message is ready to send.

## What it is responsible for

Keep the selection order and allow a removed file to stay removed even
when its upload finishes late. Retry a failed file with its original request
key so a missing reply cannot create two attachments.

## Main files

The [batch store](upload-batch.store.ts) tracks [selections](upload-batch.types.ts)
and saved file ids.
The [upload request](upload.ts) checks the 20 MiB limit before a new chat is created.
It checks the receipt and waits for the file list.
The composer reads [the same stages](upload-batch.types.ts) as the store.
Only the store writes progress or decides when the next file can start.

## How it connects

The message composer reads each file's progress to offer removal, retry or Send.

[Protocol](../../../../../libs/protocol/record/receipts/README.md) checks the
size against the same limit as Server before Web opens a new chat for a file.

The [chat session](../../conversations/session/chat-session.store.ts) supplies conversation
history and sends each file. The [composer](../../../src/app/features/conversations/elements/chat-composer.component.ts)
offers removal, retry and Send according to the batch status.

### Business logic

```mermaid
flowchart TD
  decision{"Is the file within 20 MiB?"} -->|Yes| yesPath["Start the upload"]
  decision -->|No| noPath["Stop before creating a chat"]
```

- A removed file stays removed even if its upload finishes late.
- Retrying uses the original request key, so a missing reply cannot create two attachments.
- The 20 MiB limit is checked before a new chat is created.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it). The [request tests](upload.spec.ts)
hold back the file list. The [batch tests](upload-batch.store.spec.ts) check
that receipt and delivery can arrive in either order.
