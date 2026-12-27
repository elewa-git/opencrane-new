# Destination and receipt checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Outbound connections](../README.md) › Destination and receipt checks

**Controlling which websites an assistant can reach**

Propose a destination → **Check the host and port** → Check the relay's receipt

Permission to contact a website and proof that a connection happened are two different
facts. These source files check them separately. Destinations, website lists and connection
receipts therefore stay readable when saved history is replayed.

## What it is responsible for

Keep outbound destinations, organisation website lists and connection
receipts readable during replay.

## Main files

- [Destination rules](egress.ts) check public hosts and ports and name HTTPS refusals.
- [Rule types](egress.types.ts) describe checked destinations and refusal codes.
- [Website lists](egress-domains.ts) check that each change names its author and the right stream.
- [Observations](egress-observation.ts) check the permit and connection times.

## How it connects

[Event metadata](../../envelope/README.md) identifies the actor and stream.
[Shared fields](../../fields/README.md) check identifiers and request references.
[The registry](../../main/src/registry.ts) collects the saved records.

### Business logic

- A destination needs a public host and a valid port, and refused secure requests carry a
  named reason.
- Every website list change must name its author and belong to the right stream.
- A connection record must have a matching permit and valid times.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
