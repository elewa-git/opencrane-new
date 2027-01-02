# Checking an image signature

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Hosted tool images](../../README.md) › [Publisher verification](../README.md) › Checking an image signature

**Approving a hosted tool image**

Receive the requested image → **Check signature and contents** → Return evidence to the caller

When an administrator requests a tool, the image must be the exact one its trusted publisher
signed. This code checks the signature offline and inspects the image files. It then
confirms that the operator still trusts the same key and repository.

## What it is responsible for

Check the signature offline, inspect the signed image and check that the
operator still trusts the same key and repository.

## Main files

- [publisher.types.ts](publisher.types.ts) describes the inputs and the evidence callers retain.
- [schemas.ts](schemas.ts) checks the signed statements and the files they describe.
- [hosted-verification.ts](hosted-verification.ts) checks the request and the image bytes.
- [hosted-cosign.ts](hosted-cosign.ts) verifies signatures using a checked copy of Cosign.

## How it connects

Ops starts the checked copy of Cosign, and the licence check supplies a reader so that both
checks cover the same bytes.

[Ops](../../../../../apps/ops/src/dispatcher/images/checks.ts) starts the checked copy of Cosign.
The [licence check](../../licences/README.md) supplies
a reader for the same bytes it will inspect. The [package guide](../README.md)
explains when the worker uses the result.

### Business logic

```mermaid
flowchart TD
  decision{"Is the same publisher still trusted?"} -->|Yes| yesPath["Return signature evidence"]
  decision -->|No| noPath["Image does not qualify"]
```

- The signed statements, the files they describe and the original request must all agree.
- A key or repository that the operator no longer trusts cannot support an approval, even if
  it was trusted when the check began.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/tools/images/verification
```
