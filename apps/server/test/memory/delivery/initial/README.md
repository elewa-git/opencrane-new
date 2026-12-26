# Preparing private Memory for a turn

Server chooses the facts that a person’s assistant may use, then checks that
the same person, Computer and turn still have permission to receive them.
A saved preparation contains references, never the private text itself.

## What it is responsible for

Keep the selected facts private if membership, keys, grants or the tool
catalogue change. Check slow history reads separately from the final
permission check so a long conversation can still use Memory.

## Main files

- [Preparation](../../../memory-initial-delivery.test.ts) checks identity,
  private keys, record limits and uncertain writes.
- [Membership](membership.test.ts) withdraws rights during database reads
  and tests what happens when the catalogue also becomes unavailable.
- [Catalogue](catalogue.test.ts) distinguishes renewal of an existing review
  from a changed definition, a failed check or a revoked grant.
- [History](history.test.ts) checks read costs and the short access deadline
  with up to 4,000 installation events.
- [Releasing the block](release/README.md) checks the content and credentials
  that the Computer finally receives.

## How it connects

The [private turn](../../../support/memory/delivery/initial/README.md) prepares
events, projections and encrypted facts for the [Recall service](../../../../../../libs/memory/recall/README.md).
The tests read the event log again to check that a restart cannot release text
that was already delivered.

## How to run or test it

Prepare the [Server test services](../../../README.md) and run from the repository root.
Run large histories when the host is quiet so competing tests do not consume
the time available for the access check.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory-initial-delivery.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial
```
