# File submission

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File submission](../README.md) › Source

**Sharing a file in a conversation**

Receive the document → **Inspect and scan it** → Save the clean attachment

A document needs checking before it is saved as a chat attachment. This code looks for an
earlier saved result, requests the format check and virus scan, and saves a clean upload.
When a check fails, it gives Server a safe reason to return.

## What it is responsible for

Request an isolated format check and a virus scan. Give Server a safe reason
to return if a check fails.

## Main files

- [Upload options](options.types.ts) describe commands, assistant reports and uploads. They
  limit access to scanning, storage and event history.
- [assistant-file.ts](assistant-file.ts) checks the bytes the assistant supplied for this turn.
- [upload.ts](upload.ts) checks for a saved result, inspects the file and saves a clean upload.
- [commands.ts](commands.ts) checks session access and records a file outcome in the chat.

## How it connects

[Shared refusals](../../main/README.md) distinguish a refused file from an unavailable service.
[Inspection](../../inspection/README.md) checks file contents in a worker started by Server.
The [upload route](../../../../apps/server/src/files/routes.ts) checks access again
after the [scanner client](../../scanning/src/scanner.ts) receives a reply. A member can
attach a clean file with a warning if the virus list is overdue. A screenshot or
assistant upload must wait for a current list.

## How to run or test it

Run `nice -n 10 npx vitest run scripts/upload-scanner.test.mjs` from the repository
root. The test starts a local scanner to exercise failed and mismatched replies.
