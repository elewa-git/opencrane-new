# Administration and change receipts

Exercise the information an administrator can inspect.

## What it is responsible for

Check organisation rows and what a member can see before and after a change has a saved
resolution.

## Main files

- [org-overview.test.ts](org-overview.test.ts)
- [effect-change.test.ts](effect-change.test.ts)

## How it connects

[Organisation overview](../../src/overview/README.md) reads the saved changes for the
administration screens.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/administration
```
