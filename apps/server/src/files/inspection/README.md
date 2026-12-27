# Server file inspection

When a member attaches a document, Server needs to recognise the file format
before sending the bytes to the virus scanner.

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

The [file routes](../README.md) check the caller and supply the file contents.
The [screenshot route](../../computers/screenshots.ts) also supplies a check
that the person can still see the desktop.

## How to run or test it

Run the [worker tests](../../../test/inspection/README.md) from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/inspection apps/server/test/files/requests/file-reasons.test.ts
```
