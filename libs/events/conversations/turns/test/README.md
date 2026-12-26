# Turn record examples

Keep older turns readable while checking the fields that new records supply.

## What it is responsible for

Check execution choices, private outcomes, posted messages and both kinds of stop.
Exercise every author and text format. Refuse plan references without a digest
and turn fields that do not belong to a post.

## Main files

[Turn examples](turns.test.ts) exercise the accepted values and malformed records.

## How it connects

The examples call [the validators](../src/README.md) directly. They need no
running Computer, service or database.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
