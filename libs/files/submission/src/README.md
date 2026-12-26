# File submission

Check a document before the server stores it as a chat attachment.

## What it is responsible for

Identify the file type, limit the work needed to open it and verify the virus
scan. Give the server a safe reason to return if a check fails.

## Main files

- [Upload options](options.types.ts) describe the scan verdict and limit access
  to the scanner, stored bytes and event history.
- [assistant-file.ts](assistant-file.ts) checks the bytes the assistant supplied for this turn.
- [upload.ts](upload.ts) checks for a saved result, inspects the file and saves a clean upload.
- [commands.ts](commands.ts) checks session access and records a file outcome in the chat.
- [Inspection refusals](inspection-refusal.ts) explain why the file could not be checked.
- [File format checks](types-worker.ts) open the document inside a worker supplied by Server.
- [inspection-refusal.ts](inspection-refusal.ts) checks the failure code from the worker.
- [scanner.ts](scanner.ts) sends bytes over HTTPS and checks the identity of the reply.
- [refusals.ts](refusals.ts) distinguishes a refused file from an unavailable service.

## How it connects

The [upload route](../../../../apps/server/src/files/routes.ts) checks access again
after the [scanner](../../../../infra/clamav/service.mjs) replies. A member can
attach a clean file with a warning if the virus list is overdue. A screenshot or
assistant upload must wait for a current list.

## How to run or test it

Run `nice -n 10 npx vitest run scripts/upload-scanner.test.mjs` from the repository
root. The test starts a local scanner to exercise failed and mismatched replies.
