# Checking an image signature

A trusted publisher must sign the exact image requested by an administrator.

## What it is responsible for

Check the signature offline, inspect the signed image and check that the
operator still trusts the same key and repository.

## Main files

- [publisher.types.ts](publisher.types.ts) describes the inputs and the evidence callers retain.
- [schemas.ts](schemas.ts) checks the signed statements and the files they describe.
- [hosted-verification.ts](hosted-verification.ts) checks the request and the image bytes.
- [hosted-cosign.ts](hosted-cosign.ts) verifies signatures using a checked copy of Cosign.

## How it connects

[Ops](../../../../../apps/ops/src/dispatcher/images/checks.ts) starts the checked copy of Cosign.
The [licence check](../../licences/README.md) supplies
a reader for the same bytes it will inspect. The [package guide](../README.md)
explains when the worker uses the result.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/verification
```
