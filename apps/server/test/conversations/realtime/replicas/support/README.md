# Evidence from two Server processes

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Server](../../../../../README.md) › [Server request and recovery tests](../../../../README.md) › [Conversation tests](../../../README.md) › [Live updates](../../README.md) › [Live updates across replicas](../README.md) › Evidence from two Server processes

**Following a chat live**

Read from one Server → **Record the reconnect evidence** → Compare updates with saved changes

Proving that a browser reconnected correctly requires a record of which Server replied and
where reading resumed. These helpers keep that evidence for the reconnect tests, while
leaving browser cookies and member details out of the report. A failure here could hide a
missed or repeated member change, or expose private details in test output.

## What it is responsible for

Identify the two processes and record the cursor for each reply. The cursor records
the position and which rebuild of the member list the reader saw. Keep browser
cookies and member details out of the test report.

## Main files

- [Browser examples](examples.ts) name the expected frames and membership changes.
- [Delivery and process types](replicas.types.ts) describe the evidence gathered
  for each test.

## How it connects

The reconnect tests use the recorded processes, reading positions and replies to check that
each saved change arrived once.

The [Server fixture](realtime-replicas-fixture.ts) starts the readers
and checks each socket reply. The [replica checks](../realtime-replicas-check.ts)
compare replies with saved changes.

<details>
<summary>Technical details</summary>

Keep the process and message details needed to check a browser reconnect. A reader
must return each saved member change once, even when the next connection reaches
a different Server.

</details>

## How to run or test it

Use the [Server test services](../../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/realtime/replicas
```
