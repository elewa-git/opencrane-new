# Private turn reports

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Memory request fixtures](../README.md) › Private turn reports

**Running a private assistant turn**

Start private work → **Check reports from the Computer** → Release or hold the reply

While an assistant works on a private request, its Computer sends reports back over a
connection. Only certain reports are allowed, and a reply that is still pending needs
protection. A failure in these tests could mean that a private turn produces a report it
should be unable to send, or that a pending reply is exposed.

## What it is responsible for

Check which reports a private turn may produce and how the bridge protects a pending reply.

## Main files

- [memory-report-boundaries.test.ts](memory-report-boundaries.test.ts)
- [memory-reports.test.ts](memory-reports.test.ts)

## How it connects

Shared Memory fixtures provide the saved facts and local gateway callers used to exercise
the connection.

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/reports
```
