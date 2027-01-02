# Ownership event checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [People events](../../README.md) › [Ownership records](../README.md) › Ownership event checks

**Appointing an organisation owner**

Owner appoints a member → **Check the appointment record** → Match its confirmation

Choosing a new owner and confirming that choice are two separate moments in the saved
history. This source folder defines how each one is recorded, so a reader can tell them
apart. It also covers the first owner list and owners stepping down.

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
