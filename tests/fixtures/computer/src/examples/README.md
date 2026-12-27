# Computer bridge examples

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Shared test fixtures](../../../README.md) › [Disposable Computer](../../README.md) › [Computer fixture source](../README.md) › Computer bridge examples

**Testing messages to a Computer**

Choose an example message → **Send it across the connection** → Compare the reply received

Server and the Computer must agree on the messages they exchange. These examples record the
expected requests, replies and final reports separately from the code under test. A mismatch
could mean that one side has changed its messages in a way the other may fail to understand.

## What it is responsible for

Keep expected wire values independent of the code being exercised. Use the
same examples for a live channel and a simulated assistant session.

## Main files

- [Bridge messages](bridge-examples.ts) identify requests, replies and terminal reports.
- [Codex sessions](session-examples.ts) identify native calls and notifications.

## How it connects

Server and Computer tests import the same examples for live connections and simulated
assistant sessions.

The [Server tests](../../../../../apps/server/test/README.md) and
[Computer tests](../../../../../apps/computer/test/README.md) import these
values directly. The examples contain no listeners or application code.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/bridge/report-pressure.test.ts
```
