# Gateway route examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Tool events](../../README.md) › [Gateway route confirmations](../README.md) › Gateway route examples

**Making a published tool available**

Request a route change → **Compare sample requests and receipts** → Catch a mismatched receipt

An assistant should use a route only after the gateway has loaded it. These examples check
the version details and reject a receipt that belongs to another record. A failure could
mean that a request is being mistaken for proof, or that a receipt is being accepted for the
wrong record.

## What it is responsible for

Check the generation, renderer version and digests. Reject receipts for the wrong record.

## Main files

[Gateway configuration examples](gateway-configuration.test.ts) keep wire values independent.

## How it connects

These examples use the [validators](../src/gateway-configuration.ts) without a running process.

## How to run or test it

Run `nice -n 10 npx vitest run libs/events/tools/gateway/test` at the root.
