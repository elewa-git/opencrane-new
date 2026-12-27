# Recovery checks

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Recovery checks

**Restoring an archived installation**

Open the archived installation → **Restore events and files** → Read restored data with writes blocked

When an installation is restored from an archive, people need to trust that its history is
intact. These tests check that restored events keep their identities, that current custody
is respected and that reading works while writes remain blocked. A failure could mean that
history has been altered, that custody is ignored or that someone can change the restored
copy too early.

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

Server handles requests against the restored installation, and the tests use its replies to
confirm which reads work and which writes are refused.

[Server](../../src/README.md) handles requests against the restored installation.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery
```
