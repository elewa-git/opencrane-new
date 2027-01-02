# File inspection tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › File inspection tests

**Attaching a file to a conversation**

Upload an attachment → **Inspect it within a time limit** → Accept or refuse the file

Someone may attach a damaged workbook or a report close to the 20 MiB limit while colleagues
are still using the same server. These tests check that inspection ends in time and that the
uploader gets a safe explanation when it fails. A failure here could mean that one bad file
holds up everyone else, or that an error exposes private details.

## What it is responsible for

Check how long an inspection can take and what the caller learns when it fails.

## Main files

[Worker tests](worker.test.ts) control the clock and simulate a delayed reply,
a worker that fails to start and an error containing private details.
[Refusal tests](refusal.test.ts) copy errors across the worker boundary and
check that the reader cannot report a virus detection.
[Plain text checks](plain-text.test.ts) run the real worker at the 20 MiB limit.
They check permitted whitespace and Unicode, then put a forbidden control character
in the last byte of a second report.

## How it connects

Server’s upload route relies on this inspection, and the wider upload tests send a separate
request while a damaged workbook is being checked.

The [Server tests](../README.md) exercise the upload route.
[Upload tests](../files/delivery/upload.test.ts) also run a real worker on a damaged workbook
while a separate HTTP request checks whether the server can still respond.

<details>
<summary>Technical details</summary>

A large or malformed attachment must leave Server free to handle other requests.

</details>

## How to run or test it

Run the deadline checks from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/inspection
```
