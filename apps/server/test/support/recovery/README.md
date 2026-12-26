# Recovery storage fixtures

Give recovery tests private locations for archived and restored content.

## What it is responsible for

Prepare isolated recovery directories and object stores. Simulate a storage outage only when
a test requests it.

## Main files

- [recovery-homes.ts](recovery-homes.ts)
- [restore-storage.ts](restore-storage.ts)
- [stalled-storage.ts](stalled-storage.ts)

## How it connects

[Recovery tests](../../recovery/README.md) use these resources to compare restored events
and file contents.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery/objects
```
