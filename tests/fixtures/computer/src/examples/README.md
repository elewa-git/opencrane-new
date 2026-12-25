# Computer bridge examples

Give Server and Computer tests the same independent examples of messages
on the Computer connection.

## What it is responsible for

Keep expected wire values independent of the code being exercised. Use the
same examples for a live channel and a simulated assistant session.

## Main files

- [Bridge messages](bridge-examples.ts) identify requests, replies and terminal reports.
- [Codex sessions](session-examples.ts) identify native calls and notifications.

## How it connects

The [Server tests](../../../../../apps/server/test/README.md) and
[Computer tests](../../../../../apps/computer/test/README.md) import these
values directly. The examples contain no listeners or application code.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/bridge/report-pressure.test.ts
```
