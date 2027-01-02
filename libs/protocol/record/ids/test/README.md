# Browser identifier examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Record identifiers](../README.md) › Browser identifier examples

**Returning to a saved record**

Save a reference in a link or tab → **Test the identifier rule** → Ask Server for the record

A saved reference must survive a trip through a link or browser storage. These tests fix the
allowed characters and both length limits, using examples such as missing values, encoded
slashes and lookalike letters. A failure could mean that a good link stops working or a
malformed reference reaches a request.

## What it is responsible for

Pin the allowed characters and both length limits with explicit examples.

## Main files

[record-id.test.ts](record-id.test.ts) includes missing references, path separators,
encoded slashes and characters that look like ASCII letters.

## How it connects

The tests call the browser check directly and need no running silo.

The tests exercise the [browser check](../src/record-id.ts) from the
[package guide](../README.md) without needing a running silo.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/record/ids/test` from the root.
