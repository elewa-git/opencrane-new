# Evidence from two Server processes

Keep the process and message details needed to check a browser reconnect. A reader
must return each saved member change once, even when the next connection reaches
a different Server.

## What it is responsible for

Identify the two processes and record the cursor for each reply. The cursor records
the position and which rebuild of the member list the reader saw. Keep browser
cookies and member details out of the test report.

## Main files

- [Browser examples](examples.ts) name the expected frames and membership changes.
- [Delivery and process types](replicas.types.ts) describe the evidence gathered
  for each test.

## How it connects

The [Server fixture](../../../../realtime-replicas-fixture.ts) starts the readers
and checks each socket reply. The [replica checks](../realtime-replicas-check.ts)
compare replies with saved changes.

## How to run or test it

Use the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/replicas
```
