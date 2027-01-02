# Server file inspection

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Files](../README.md) › Server file inspection

**Sharing a file in a chat**

Member attaches a file → **Recognise its format** → Scan it for viruses

A file's name can be misleading, so OpenCrane looks at the contents before the virus scanner
receives them. This step recognises the format of uploads, screenshots and files made by an
assistant, using the same settings for all three.

## What it is responsible for

Give uploads, screenshots and assistant files the same inspection settings.
[Inspection](../../../../../libs/files/inspection/README.md) decides which formats
to accept. [Submission](../../../../../libs/files/submission/README.md) records
the result in the conversation.

## Main files

[The upload adapter](upload.ts) supplies the inspector to the file submission
operation and to [assistant publications](../artifacts.ts).
[The launcher](inspect-file.ts) caps the worker heap and waits for shutdown.
[The worker](types-worker.ts) validates the input and runs the
[format checks](../../../../../libs/files/inspection/src/types-worker.ts).
[The startup message](inspection-messages.ts) begins the inspection deadline.
After that, only the recognised media type or a safe failure crosses back to
Server. Once shutdown starts, a late message cannot start another timer.

## How it connects

The file routes check the caller and hand over the contents, then the conversation records
the inspection result.

The [file routes](../README.md) check the caller and supply the file contents.
The [screenshot route](../../computers/screenshots.ts) also supplies a check
that the person can still see the desktop.

### Business logic

```mermaid
flowchart TD
  decision{"Is the format accepted?"} -->|Yes| yesPath["Send to virus scanner"]
  decision -->|No| noPath["Return a safe failure"]
```

- Only a recognised media type or a safe failure returns to Server.
- Screenshots also need a check that the person can still see the desktop.

## How to run or test it

Run the [worker tests](../../../test/inspection/README.md) from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/inspection apps/server/test/files/requests/file-reasons.test.ts
```
