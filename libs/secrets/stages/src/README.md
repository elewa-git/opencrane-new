# Connection stage checks

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Secrets](../../README.md) › [Pending connection credentials](../README.md) › Connection stage checks

**Connecting a tool account**

Describe the pending change → **Check its owner and credential** → Find the matching private copy

A connection request must find the private copy it prepared, even after an interruption.
This code checks who owns the pending change and gives its copy a stable name and labels.

## What it is responsible for

Identify a pending connection change and check the credential supplied by storage.

## Main files

- [Pending operations](connection-custody-stage.types.ts) describe the fields each owner needs.
- [Stage schema](connection-custody-stage.ts) checks who owns the operation.
- [Credential formats](connection-custody-values.ts) distinguish a supplied key from an OAuth token.
- [Object identity](connection-custody-identity.ts) derives its name and labels.
- [Credential check](connection-custody-digest.ts) checks the private copy against the operation.

## How it connects

Storage supplies the record and any private material, then uses the result to match a
credential to its operation.

[Storage](../../main/README.md) supplies the record and any private material.
The [shared digest](../../../events/digest/README.md) keeps names stable.
These checks open no files or network connections.

### Business logic

- A supplied key and an OAuth token are recognised as different credential formats.
- A matching credential does not give an agent permission to use it.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
