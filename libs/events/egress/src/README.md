# Destination and receipt checks

Check a proposed host separately from what the relay actually did.

## What it is responsible for

Keep outbound destinations, organisation website lists and connection
receipts readable during replay.

## Main files

- [Destination rules](egress.ts) check public hosts and exact ports.
- [Rule types](egress.types.ts) describe the checked destination used by Projections.
- [Website lists](egress-domains.ts) identify the organisation's policy stream.
- [Observations](egress-observation.ts) check the permit and connection times.

## How it connects

[Event metadata](../../envelope/README.md) identifies the actor and stream.
[Shared fields](../../fields/README.md) check identifiers and request references.
[The registry](../../main/src/registry.ts) collects the saved records.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
