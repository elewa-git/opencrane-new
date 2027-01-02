# Provider verification examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Model and spending contracts](../../README.md) › [Provider check receipts](../README.md) › Provider verification examples

**Connecting a model provider**

Prepare a sample gateway reply → **Compare it with the request** → Investigate any wrong result

A provider test is useful only when its receipt belongs to the connection being tested.
These examples cover saved checks, refusals, mismatched receipts and unrecognised replies. A
failure could mean that an administrator sees a result for the wrong connection, or that
private fields appear in settings.

## What it is responsible for

Reject mismatched receipts and ensure private fields never appear in the result.

## Main files

[verification.test.ts](verification.test.ts) covers saved checks, refusals and unrecognised replies.

## How it connects

Maintainers run the examples in memory against the receipt checks, using the same provider
replies and signed request contract.

[The package](../README.md) uses [provider replies](../../providers/README.md)
and [the signed request contract](../../verification/README.md) in memory.

<details>
<summary>Technical details</summary>

Read a signed check’s result without calling the provider again.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/models/provider-checks/test` at the root.
