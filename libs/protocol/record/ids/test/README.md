# Browser identifier examples

A saved identifier must survive a return trip through a link or browser storage.

## What it is responsible for

Pin the allowed characters and both length limits with explicit examples.

## Main files

[record-id.test.ts](record-id.test.ts) includes missing references, path separators,
encoded slashes and characters that look like ASCII letters.

## How it connects

The tests exercise the [browser check](../src/record-id.ts) from the
[package guide](../README.md) without needing a running silo.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/ids/test` from the root.
