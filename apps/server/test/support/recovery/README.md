# Recovery storage fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › Recovery storage fixtures

**Recovering an organisation's data**

Create private archive and restore locations → **Restore the saved events and files** → Compare them with the originals

After data is lost, an organisation needs its history and files back intact. These fixtures
give each recovery test separate places for archived and restored content, and can simulate
a storage outage when asked. A failure could mean that restored events or files differ from
the originals, or that an outage was handled incorrectly.

## What it is responsible for

Prepare isolated recovery directories and object stores. Simulate a storage outage only when
a test requests it.

## Main files

- [recovery-homes.ts](recovery-homes.ts)
- [restore-storage.ts](restore-storage.ts)
- [stalled-storage.ts](stalled-storage.ts)

## How it connects

Recovery tests use these isolated locations to compare what was archived with what came
back.

[Recovery tests](../../recovery/README.md) use these resources to compare restored events
and file contents.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery/objects
```
