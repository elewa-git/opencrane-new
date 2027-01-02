# Digest implementation

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Saved request and file digests](../README.md) › Digest implementation

**Hashing files, commands and receipts**

Choose the expected format → **Hash bytes, JSON or receipt text** → Return the digest

Node services must calculate the same digest for the same content, or saved records will no
longer match. These files provide one function each for raw bytes, JSON and receipt text,
and describe the JSON values a caller may supply. The caller chooses the format the saved
record expects and checks the fields before treating them as a command.

## What it is responsible for

Hash the supplied bytes, JSON encoding or receipt text. The caller chooses which
format the saved record expects.

## Main files

[Digest functions](digest.ts) implement the three forms used by
[Events](../../README.md).
[Digest input](digest.types.ts) describes the JSON values and containers a caller
may supply. The caller checks the fields before treating them as a command.

## How it connects

The [tool JSON reader](../../json/src/lossless-json.ts) supplies checked text.
The [Computer](../../../../apps/computer/src/files/files.ts) supplies file bytes.
Both import this package directly.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-digest`
and the [compatibility tests](../test/README.md).
