# Confirming a refusal

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Permission to change Memory](../README.md) › Confirming a refusal

**Testing Memory permissions**

Supply a refusal or read error → **Check how it is classified** → Confirm real refusals stay visible

A dropped connection and a lost membership can both stop a change, yet they mean different
things to the person waiting. These tests cover lost membership, a refused Memory request, a
changed permission and an unavailable dependency. A failure could mean that a real refusal
is hidden, or that a temporary fault is reported as someone losing access.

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
