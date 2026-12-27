# File lists and saved uploads

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Files](../../README.md) › [File delivery](../README.md) › File lists and saved uploads

**Sharing files in a conversation**

Confirm conversation membership → **Find visible saved uploads** → Retrieve the authorised bytes

A file uploaded a moment ago may be saved before it reaches the list a member sees. This
code spots that gap and works out which files the member may see from their current place in
the chat.

## What it is responsible for

Find an upload that is missing from the file list without reading old messages
again. Only an upload in this chat should delay a list with valid progress.
Use the current join position to exclude earlier files and match each requested
path to the original upload.

## Main files

[receipt.ts](receipt.ts) checks whether the Computer already acknowledged this upload.
It reads the chat rows that Server has already loaded.

[list.types.ts](list.types.ts) defines the caller options, worker positions and upload rows.
[list.ts](list.ts) checks both workers' positions and later events in the chat.
It lists uploads since the current join and checks the saved event for a
requested file. Participants other than the creator can list only screenshots.

## How it connects

The [file route](../../../../apps/server/src/files/README.md) checks membership
and verifies screenshot access before sending bytes. [Projections](../../../projections/README.md)
provides the file list. Use the silo, event store and database reader from
[People](../../../people/main/src/membership/groups/options.ts).
Use the [shared refusal](../../main/src/refusals.ts) if access fails.
Server uses [Storage](../../storage/src/README.md) to retrieve the authorised bytes.
The check uses the saved rows in PostgreSQL and the conversation stream in
[NATS JetStream](../../../event-store/README.md).

### Business logic

- A missing upload in another chat does not delay this chat's list.
- Files from before the current join are excluded, and participants other than the creator
  can list only screenshots.

## How to run or test it

Use Docker, the test NATS server and a disposable database in `PG_TEST_URL`.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery/file-upload-failures.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files/delivery/upload.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/desktop/screenshots.test.ts apps/server/test/files/publication/assistant-files.test.ts
```
