# File list progress

Keep a saved upload visible as pending while the file list catches up.

## What it is responsible for

Find an upload that is missing from the file list without reading old messages
again. Only an upload in this chat should delay a list with valid progress.

## Main files

- [list.ts](list.ts) checks both workers' positions and any later events in the chat.

## How it connects

The [file route](../../../../../apps/server/src/files/README.md) checks access.
This check uses the saved rows in PostgreSQL and the conversation stream in
[NATS JetStream](../../../../event-store/README.md).

## How to run or test it

Use Docker, the test NATS server and a disposable database in `PG_TEST_URL`.

```sh
nice -n 10 npx vitest run apps/server/test/upload.test.ts
```
