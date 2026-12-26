# Event store timing fixture

Make retry tests wait for a short, controlled deduplication window.

## What it is responsible for

Create a private event stream and shorten its duplicate window only while the stream is
empty.

## Main files

- [duplicate-window.ts](duplicate-window.ts)

## How it connects

[Server process tests](../../../process/README.md) check that the fixture refuses a
populated stream.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/process/duplicate-window.test.ts
```
