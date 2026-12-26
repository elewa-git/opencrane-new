# Files attached to a message

A person can attach several files to a message. The composer shows progress
for each file and waits until the conversation records its delivery.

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

[Protocol](../../../../../libs/protocol/record/receipts/README.md) checks the
size against the same limit as Server before Web opens a new chat for a file.

The [chat session](../../conversations/session/chat-session.store.ts) supplies conversation
history and sends each file. The [composer](../../../src/app/features/conversations/elements/chat-composer.component.ts)
offers removal, retry and Send according to the batch status.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it). The [request tests](upload.spec.ts)
hold back the file list. The [batch tests](upload-batch.store.spec.ts) check
that receipt and delivery can arrive in either order.
