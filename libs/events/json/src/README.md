# Tool JSON reader

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Lossless JSON for tools](../README.md) › Tool JSON reader

**Approving a tool call**

Receive raw tool text → **Scan tokens and build tree** → Hash comparison text into digest

Approval checks need the original spelling of each number, which is lost once text becomes
ordinary JavaScript values. This source folder holds the reader that checks the received
text first, including how deeply its values are nested. It returns the decoded value, a text
form for comparison and a digest that identifies the input.

## What it is responsible for

Check one value and return its decoded tree, comparison text and digest.

## Main files

- [Reader](lossless-json.ts) checks each token and its nesting depth.
- [Value types](lossless-json.types.ts) describe how each kind of value is stored.

## How it connects

The [private request reader](../../../models/decision-request/src/decision-request-body.ts)
checks the original text here. The [digest package](../../digest/README.md) hashes
the comparison text in Node.

<details>
<summary>Technical details</summary>

Read the received text before the caller converts numbers to JavaScript values.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-json`
and the [reader tests](../test/README.md).
