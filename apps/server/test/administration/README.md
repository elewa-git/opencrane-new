# Administration and change receipts

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Administration and change receipts

**Checking what administrators see**

Change organisation records → **Test the administrator's view** → Correct any mismatch

Administrators rely on the organisation overview to understand its current state. These
tests check the details it lists. They also check what a member sees before and after the
outcome of a change is saved. A failure could mean the screen shows wrong information or
presents a change incorrectly.

## What it is responsible for

Check organisation rows and what a member can see before and after a change has a saved
resolution.

## Main files

- [org-overview.test.ts](org-overview.test.ts)
- [effect-change.test.ts](effect-change.test.ts)

## How it connects

Contributors run them when changing the organisation overview, which reads saved changes for
the administration screens.

[Organisation overview](../../src/overview/README.md) reads the saved changes for the
administration screens.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/administration
```
