# Turn record examples

Keep older turns readable while checking the fields that new records supply.

## What it is responsible for

Check execution choices, private outcomes, message fields and both kinds of stop.

## Main files

[Turn examples](turns.test.ts) exercise the accepted values and malformed records.

## How it connects

The examples call [the validators](../src/README.md) directly. They need no
running Computer, service or database.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it).
