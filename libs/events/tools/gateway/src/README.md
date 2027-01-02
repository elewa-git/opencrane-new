# Gateway event checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Gateway route confirmations](../README.md) › Gateway event checks

**Making a published tool available**

Request new gateway routes → **Check the request and confirmation** → Read each server's receipt

A request to change routes and proof that the change loaded are separate facts. These
definitions check both, along with a receipt for each tool server. Readers can then tell a
change that was only requested from one that a gateway process confirmed.

## What it is responsible for

Validate the reviewed entries, the confirmation for the whole configuration
and each tool server's receipt.

## Main files

[Gateway configuration](gateway-configuration.ts) defines the validators and event examples.
[The acknowledgement](gateway-configuration.types.ts) also needs the stream position.

## How it connects

[Catalogue review](../../catalogue/src/review.ts) defines the fields of each entry.
[Shared fields](../../../fields/src/fields.ts) check each identifier and digest.
The [registry](../../../main/src/registry.ts) reads the three event definitions.

### Business logic

- The confirmation covers the whole configuration, while each receipt covers one tool
  server.
- A confirmation also needs its position in the event stream.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
