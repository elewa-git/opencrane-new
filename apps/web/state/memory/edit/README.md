# Correction requests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Memory requests and saved facts](../README.md) › Correction requests

**Looking after saved facts**

Open a saved fact → **Correct its wording** → See the new version

A remembered fact can be wrong or out of date. A member with permission can replace the
text, and the website keeps track of the version they reviewed. Once Server confirms the
change, the panel waits for a limited time for the corrected version to appear.

## What it is responsible for

Send one correction for the reviewed revision. When Server confirms the
change, read the latest detail until that revision is visible or the wait
ends. A failed refresh can repeat the read without repeating the write.

## Main files

[The editor store](memory-edit.store.ts) owns the private draft, command
and wait. [Editor states](memory-edit.types.ts) distinguish a stale revision
from an unconfirmed change.

## How it connects

The correction form supplies the chosen fact and permission to change it, then shows whether
the change was confirmed.

The [editor](../../../src/app/features/memory/edit/README.md) supplies
the selected fact and permission to correct it. The [request helpers](../requests/README.md)
check each reply. A refusal clears protected details in the [panel](../README.md).

### Business logic

- Each correction applies to the version the member reviewed.
- An outdated version is reported separately from an unconfirmed change.
- If the refresh fails after a confirmed change, only the read is repeated.

## How to run or test it

Run the [editor tests](../../../src/app/features/memory/edit/README.md#how-to-run-or-test-it)
to check revision conflicts, a missing reply and loss of access.
