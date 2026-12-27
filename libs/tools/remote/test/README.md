# Remote tool examples

Exercise the checks before a credential leaves Gateway and before a reply reaches a computer.

## What it is responsible for

Check that a safe response arrives unchanged, that a reply belongs to the
original request and that error details stay private.

## Main files

[Exchange tests](reply.test.ts) cover response checks and the revision capability.
They also refuse to open a connection for credentials without finite send limits.

## How it connects

The tests supply independent JSON examples to the [validators](../src/README.md).
They run without a live tool or gateway.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) to run the examples.
