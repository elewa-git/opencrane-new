# Connection stage checks

Identify the private copy that a connection request prepared.

## What it is responsible for

Identify a pending connection change and check the credential supplied by storage.

## Main files

- [Pending operations](connection-custody-stage.types.ts) describe the fields each owner needs.
- [Stage schema](connection-custody-stage.ts) checks who owns the operation.
- [Credential formats](connection-custody-values.ts) distinguish a supplied key from an OAuth token.
- [Object identity](connection-custody-identity.ts) derives its name and labels.
- [Credential check](connection-custody-digest.ts) checks the private copy against the operation.

## How it connects

[Storage](../../main/README.md) supplies the record and any private material.
The [shared digest](../../../events/digest/README.md) keeps names stable.
These checks open no files or network connections.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).
