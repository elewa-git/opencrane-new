# Checking a turn and its facts

Verify an assistant’s original turn and the facts it relies on before saving a change.

## What it is responsible for

Check the signed fields and supporting revisions. Give the caller a way to
check later events again before it commits or returns a receipt.

## Main files

- [Admission types](admission.types.ts) bind the original turn to its deadline and grants.
- [Evidence types](evidence.types.ts) name the fields required from the request and turn.
- [Evidence](evidence.ts) matches the requester and the exact revisions the assistant saw.
- [Lineage](lineage.ts) checks that the turn is still open and its facts are current.

## How it connects

[Server](../../../../apps/server/src/memory/README.md) supplies current
permission checks. [Recall](../../recall/README.md) verifies the signed
revisions. [Recorded facts](../../recorded-facts/README.md)
checks revisions from stored events.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) and the
[turn examples](../test/README.md).
