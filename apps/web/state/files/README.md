# Conversation file requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Conversation file requests

**Sharing files in a conversation**

Choose a file → **Save and track it** → Preview or download it

People attach documents to a chat, capture an assistant's screen and open files the
assistant has made. The website follows each file from the first request to the preview. If
a reply goes missing, it keeps track of the original request to help avoid a second copy.

## What it is responsible for

Keep an upload's request key until Server confirms the file. For a screenshot
with a lost reply, wait for a fresh file list before offering to repeat the
same request.

Keep the conversation id and path separate from the option to show a preview.
An ampersand or question mark in a filename must stay part of the name.
Stop reading after 20 MiB. Cancel the previous read on retry or close,
clear the saved text and release any local image or PDF address.

## Main files

The [saved file reader](records/README.md) checks uploaded files and rejected
screenshots before the transcript and Files panel present them.

The [drop store](file-drop.store.ts) follows a file drag across the transcript
and composer. It clears the highlight on resize or loss of focus.

The [workspace file store](workspace/README.md) matches assistant files and
screenshots to the current [session](workspace/workspace-files.types.ts). It opens Files
after a successful status check. An ordinary upload is for its sender. A
screenshot can be read by other participants, and an assistant file needs a
matching saved attachment before the conversation creator can preview it.
Server checks access again when serving the file.

A [capture phase](screenshots/screenshot-capture.types.ts) describes the browser request.
A saved file id, a rejection and a reply that needs a history check each
offer a different action. The file creator label is for display only.

Each card keeps its own [thumbnail](preview/thumbnail.store.ts) retry count.
The next attempt gets a fresh address without changing the file path.

[File details](file-presentation.ts) match a screenshot to its saved id and
transcript path. The composer and transcript use the same warning checked
by Protocol when an upload was scanned with an older virus list.

The [upload request](uploads/upload.ts) and [screenshot capture](screenshots/README.md)
check the [saved receipt](../../../../libs/protocol/record/receipts/src/append-receipt.ts)
before reporting success. Both use the same file id and warning checks as
the transcript. An upload then waits for the file list to catch up.
The [batch](uploads/README.md) tracks progress and lets a person send the
attachment once its delivery appears in the conversation.
[Screenshot state](screenshots/screenshot-capture.types.ts) keeps the original reference
when a reply goes missing and ignores late replies after a reset.

[File refusal messages](file-refusal-words.ts) explain rejected uploads and
files the assistant could not publish. A reason the reader does not recognise
uses the caller's fallback.

[File addresses](file-url.ts) build the original and preview links.
The [preview store](preview/README.md) reads the file and chooses a
[viewer or recovery action](preview/file-preview.types.ts). HTML is available only
as a download. An SVG image stays on Server's protected route.

## How it connects

Message cards, the Files panel and the preview dialog share the same file address, and
Server checks access each time it is used.

[Chat](../../src/app/features/conversations/workspace/README.md) and the [preview dialog](../../src/app/features/files/preview/README.md)
use the [file route](../../../server/src/files/README.md). A link identifies
a file but gives the reader no extra permission. The store tells the dialog
when to ask the workspace for a fresh access check. Server decides whether
the member can still read the file.

### Business logic

```mermaid
flowchart TD
  decision{"Did Server confirm the file?"} -->|Yes| yesPath["Show it in the conversation"]
  decision -->|No| noPath["Check before repeating"]
```

- An upload keeps its request key until Server confirms the file.
- A screenshot with a lost reply needs a fresh file list before the person can try again.
- Previews stop reading after 20 MiB, and HTML stays out of the viewer.

## How to run or test it

Run the [upload](uploads/upload.spec.ts), [batch](uploads/upload-batch.store.spec.ts),
[screenshot](screenshots/screenshot-capture.store.spec.ts), [address](file-url.spec.ts)
and [preview](preview/file-preview.store.spec.ts) checks from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/files/**/*.spec.ts'
```
