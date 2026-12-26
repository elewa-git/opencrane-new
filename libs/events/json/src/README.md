# Tool JSON reader

Read the received text before the caller converts numbers to JavaScript values.

## What it is responsible for

Check one value and return its decoded tree, comparison text and digest.

## Main files

- [Reader](lossless-json.ts) checks each token and its nesting depth.
- [Value types](lossless-json.types.ts) describe how each kind of value is stored.

## How it connects

The [private request reader](../../../models/decision-request/src/decision-request-body.ts)
checks the original text here. The [digest package](../../digest/README.md) hashes
the comparison text in Node.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-json`
and the [reader tests](../test/README.md).
