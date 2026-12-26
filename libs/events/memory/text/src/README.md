# Text validation

Keep the same acceptance rules whenever a member supplies personal text.

## What it is responsible for

Validate the UTF-8 length and the control characters without changing the input.

## Main files

[Memory text](memory-text.ts) exports `memoryTextSchema`.

## How it connects

Zod invokes local checks using the standard text encoder and decoder.
The [package guide](../README.md) lists the services that use the result.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-memory-text` from the repository root.
