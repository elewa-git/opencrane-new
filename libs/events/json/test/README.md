# Lossless JSON tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Lossless JSON for tools](../README.md) › Lossless JSON tests

**Approving a tool call**

Change the JSON reader → **Run local reader examples** → Confirm digest and rejection behaviour

These local tests verify the exact comparison text and digests produced for tool requests
and approval records without an external tool server. A failure means distinct number
spellings could merge, array order could shift, or ambiguous field names and malformed
strings could pass unchecked.

## What it is responsible for

Keep number spellings distinct, preserve array order and refuse ambiguous names
or malformed strings.

## Main files

[Reader tests](lossless-json.test.ts) check the exact text and digest produced
by the [reader](../src/lossless-json.ts).

## How it connects

A fresh Node process imports the reader and the [digest package](../../digest/README.md).
These tests use local examples and require no external tool server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/events/json/test`.
