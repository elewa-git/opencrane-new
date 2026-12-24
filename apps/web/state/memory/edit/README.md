# Correction requests

Keep the fact the member reviewed together with the replacement text.

## What it is responsible for

Send one correction for the reviewed revision. When Server confirms the
change, read the latest detail until that revision is visible or the wait
ends. A failed refresh can repeat the read without repeating the write.

## Main files

[The editor store](memory-edit.store.ts) owns the private draft, command
and wait. [Editor states](memory-edit.types.ts) distinguish a stale revision
from an unconfirmed change.

## How it connects

The [editor](../../../src/app/features/memory/edit/README.md) supplies
the selected fact and permission to correct it. The [request helpers](../requests/README.md)
check each reply. A refusal clears protected details in the [panel](../README.md).

## How to run or test it

Run the [editor tests](../../../src/app/features/memory/edit/README.md#how-to-run-or-test-it)
to check revision conflicts, a missing reply and loss of access.
