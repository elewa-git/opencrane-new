# Saving a fact from an assistant turn

Check that Remember uses only facts the assistant received on this turn.

## What it is responsible for

Require a signed Recall proof and the complete set of source revisions.
Check access again before saving. If an answer is lost, recover the original
receipt and keep a single fact.

## Main files

- [Access](access.test.ts) covers policy, write grants and signed proofs.
- [Scope](scope.test.ts) refuses a different owner or an expired dependency.
- [Lineage](lineage.test.ts) compares all delivered references with saved events,
  including changes while the command is running.
- [Preparation](preparation.test.ts) checks the new revision key when a turn ends
  or the write must be recovered.

## How it connects

The [request helpers](../../../support/memory/mcp/requests/README.md) use real
Recall replies. [Memory commands](../../../../../../libs/memory/changes/README.md)
check the evidence, save a fact and reconcile an uncertain write.

## How to run or test it

With the [Server test services](../../../README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/mcp/remember/
```
