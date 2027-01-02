# Preparing private Memory for a turn

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Memory request fixtures](../../README.md) › [Changes made through Memory tools](../README.md) › Preparing private Memory for a turn

**Starting a private assistant turn**

Select the member’s facts → **Recheck identity and access** → Release the facts to the Computer

Before an assistant can use someone’s private facts, Server must choose them and confirm
that the same person, Computer and turn may still receive them. The saved preparation holds
references and leaves out the private text. A failure could mean that facts reach a turn
after access has changed, or that a long conversation can no longer use Memory.

## What it is responsible for

Keep the selected facts private if membership, keys, grants or the tool
catalogue change. Check slow history reads separately from the final
permission check so a long conversation can still use Memory.

## Main files

- [Preparation](memory-initial-delivery.test.ts) checks identity,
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

The Recall service uses the prepared events and encrypted facts, while the tests reread the
event log to confirm that a restart cannot release delivered text again.

The [private turn](../../../support/memory/delivery/initial/README.md) prepares
events, projections and encrypted facts for the [Recall service](../../../../../../libs/memory/recall/README.md).
The tests read the event log again to check that a restart cannot release text
that was already delivered.

## How to run or test it

Prepare the [Server test services](../../../README.md) and run from the repository root.
Run large histories when the host is quiet so competing tests do not consume
the time available for the access check.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial
```
