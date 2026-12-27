# Text validation

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Memory event checks](../../README.md) › [Memory text](../README.md) › Text validation

**Saving and reading personal text**

Pass supplied personal text → **Run local encoding and code checks** → Return unchanged valid text

Personal answers, facts and personas should meet the same rules wherever they are checked.
This source folder holds the shared check for text size and control characters. It also
confirms that text stays the same after being converted to stored bytes and back, and it
never alters the text it accepts.

## What it is responsible for

Validate the UTF-8 length and the control characters without changing the input.

## Main files

[Memory text](memory-text.ts) exports `memoryTextSchema`.

## How it connects

Zod invokes local checks using the standard text encoder and decoder.
The [package guide](../README.md) lists the services that use the result.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-memory-text` from the repository root.
