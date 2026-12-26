# Digest compatibility tests

Keep command identifiers and file digests readable across upgrades.

## What it is responsible for

Compare text, bytes and JSON results against a published example and the original
Node calculation. Preserve the errors JavaScript callers receive for invalid inputs.

## Main files

[Digest tests](digest.test.ts) exercise the public package and the
[implementation](../src/digest.ts).

## How it connects

The tests run a fresh Node process to check package resolution without a bundler.
The [Computer runtime test](../../../../apps/computer/test/installation/record-id-runtime.test.ts)
also uses the files listed in the image recipe.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/digest/test`.
