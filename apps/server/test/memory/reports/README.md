# Private turn reports

Inspect the reports that cross a private Computer connection.

## What it is responsible for

Check which reports a private turn may produce and how the bridge protects a pending reply.

## Main files

- [memory-report-boundaries.test.ts](memory-report-boundaries.test.ts)
- [memory-reports.test.ts](memory-reports.test.ts)

## How it connects

[Memory fixtures](../../support/memory/README.md) supply saved facts and the local gateway
callers used by these tests.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/reports
```
