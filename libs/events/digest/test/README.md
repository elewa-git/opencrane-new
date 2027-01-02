# Digest compatibility tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Saved request and file digests](../README.md) › Digest compatibility tests

**Upgrading OpenCrane safely**

Save a command and its digest → **Recalculate the digest after an upgrade** → Recognise the same command again

A saved file or command is recognised later by a short value worked out from its exact
bytes, called a digest. If an upgrade changed that calculation, old records would stop
matching. These tests compare text, bytes and JSON results with a published example and the
original calculation.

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

### Business logic

- A failed error check means JavaScript callers would see a different error for invalid
  input.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/digest/test`.
