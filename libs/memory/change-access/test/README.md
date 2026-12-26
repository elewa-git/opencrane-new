# Confirming a refusal

Check how a Memory command distinguishes lost permission from an interrupted read.

## What it is responsible for

Keep confirmed refusals visible. A failure to read a dependency cannot by
itself remove a member or revoke access.

## Main files

[Authority tests](change-authority.test.ts) cover a lost membership,
a refused Memory request, a changed permission and an unavailable dependency.

## How it connects

The tests supply errors to the [change check](../src/change-authority.ts)
in memory. [Server tests](../../../../apps/server/test/memory/README.md)
exercise the complete command with the running services.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/change-access/test
```
