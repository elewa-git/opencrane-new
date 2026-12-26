# Gateway event checks

Distinguish a requested route change from a confirmed load.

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

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
