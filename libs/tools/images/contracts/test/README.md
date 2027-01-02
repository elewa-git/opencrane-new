# Image input examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Hosted image scan contract](../README.md) › Image input examples

**Publishing a hosted tool**

Describe the image to scan → **Test the accepted details** → Start checks with valid input

An image check depends on accurate details about the attempt, publisher and image layers.
These tests try supported platforms, digest formats, byte counts and saved results using
example data. A failure would mean that a scan could accept incorrect details, or that
services could disagree about a recorded result.

## What it is responsible for

Check the input accepted for a saved attempt, the publisher and the layer list.

## Main files

[settings.test.ts](settings.test.ts) covers both supported platforms, digest
formats, required settings, byte counts and the number of layers.
[receipts.test.ts](receipts.test.ts) checks event names, job triggers and saved
results with examples independent of the public constants.

## How it connects

Developers run these examples when changing the shared scan contract, without opening
private files or starting a scanner.

The examples exercise the [settings validators](../src/settings.ts).
The [package guide](../README.md) links to the dispatcher tests.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/tools/images/contracts/test
```
