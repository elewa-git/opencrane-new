# Correcting and forgetting a fact

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Private Memory tool requests](../README.md) › Correcting and forgetting a fact

**Changing a saved fact through an assistant**

Recall the current fact → **Correct or forget that revision** → Return the recorded result

A member may ask to correct a fact that somebody else has just changed. The service must
refuse an outdated revision and recover the original result if a reply goes missing. When
these tests fail, a newer correction could be overwritten, a repeated request could give a
different result or a change could go ahead after access was withdrawn.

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

Memory commands record the change and its receipt, while the shared test setup supplies the
backend and the final permission checks.

The [shared fixture](../../../support/memory/mcp/README.md) supplies the backend
and the final permission checks. [Memory commands](../../../../../../libs/memory/changes/README.md)
own the recorded change and its receipt.

## How to run or test it

With the [Server test services](../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/changes/
```
