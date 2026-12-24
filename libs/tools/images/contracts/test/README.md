# Image input examples

These checks use example data without opening private files or starting a scanner.

## What it is responsible for

Check the input accepted for a saved attempt, the publisher and the layer list.

## Main files

[settings.test.ts](settings.test.ts) covers both supported platforms, digest
formats, required settings, byte counts and the number of layers.
[receipts.test.ts](receipts.test.ts) checks event names, job triggers and saved
results with examples independent of the public constants.

## How it connects

The examples exercise the [settings validators](../src/settings.ts).
The [package guide](../README.md) links to the dispatcher tests.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/tools/images/contracts/test
```
