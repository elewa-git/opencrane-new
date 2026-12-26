# Correcting and forgetting a fact

Check changes to one existing fact through the private Memory tools.

## What it is responsible for

Refuse stale revisions, changed dependencies and withdrawn access. A repeated
command must recover the original result even when the caller lost its reply.

## Main files

- [Access](access.test.ts) checks policy and the proof of the revision being changed.
- [Correction](correction.test.ts) covers replacement text, conflicting attempts
  and withdrawals while preparing or saving the replacement.
- [Forget](forget.test.ts) checks removal, cleanup and recovery with missing keys.
- [Publication](publication.test.ts) checks what happens when the conversation
  closes or the member loses access before a result is returned.

## How it connects

The [shared fixture](../../../support/memory/mcp/README.md) supplies the backend
and the final permission checks. [Memory commands](../../../../../../libs/memory/changes/README.md)
own the recorded change and its receipt.

## How to run or test it

With the [Server test services](../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/changes/
```
