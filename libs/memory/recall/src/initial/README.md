# Initial Memory for a private turn

[Memory Recall](../../README.md) prepares a small set of facts for a turn
that is already running.

## What it is responsible for

Check the requester, the current computer and the scope before including
a fact. Check again before returning the preview.

## Main files

- [access.ts](access.ts) confirms membership and remembers the permissions
  checked for this load.
- [delivery.ts](delivery.ts) records the selected revisions. It checks
  the keys, turn and access again before handing over the text once.
- [initial.types.ts](initial.types.ts) ties permission checks and saved revisions to one turn.
- [preview.ts](preview.ts) selects permitted preferences and pinned facts.
  It checks the size of the block the computer would receive.

## How it connects

[Server](../../../../../apps/server/src/memory/README.md) supplies the turn.
[People](../../../../people/main/README.md) checks saved membership.
[Permission](../../../../authz/main/README.md) checks current rights.
[Isolation](../../../../isolation/main/README.md) checks the private keys.
The preview alone cannot start a computer or call a tool.

## How to run or test it

Run the [initial delivery tests](../../../../../apps/server/test/memory-initial-delivery.test.ts)
with the [Server test services](../../../../../apps/server/README.md#how-to-run-or-test-it).
