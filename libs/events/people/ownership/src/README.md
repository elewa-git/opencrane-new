# Ownership event checks

Keep an appointment distinct from its confirmation when reading saved events.

## What it is responsible for

Check records describing the first owner list, appointments, confirmations and step downs.
[People](../../../../people/main/README.md) decides whether a change is allowed.

## Main files

[Ownership](ownership.ts) defines the four checks, event names, streams and examples.

## How it connects

The [event registry](../../../main/src/registry.ts) includes the definitions.
Both the confirmation worker and the member projection use the same
[record identifiers](../../../fields/src/ids.ts) when matching a confirmation to a request.

## How to run or test it

Run `nice -n 10 npx vitest run tests/events/registry/test/generated-examples.test.ts` at the root.
