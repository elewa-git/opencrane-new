# Recovery checks

Follow an archived installation through restoration.

## What it is responsible for

Check that restored events retain their identities, current custody is respected and
restored reads work while writes remain blocked.

## Main files

- [recovery-custody.test.ts](recovery-custody.test.ts)
- [recovery-event-target.test.ts](recovery-event-target.test.ts)
- [recovery-restore.test.ts](recovery-restore.test.ts)
- [restored-read-only.test.ts](restored-read-only.test.ts)
- [Restoring files](objects/README.md)

## How it connects

[Server](../../src/README.md) handles requests against the restored installation.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery
```
