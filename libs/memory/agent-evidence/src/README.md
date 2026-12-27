# Checking a turn and its facts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Memory](../../README.md) › [Facts behind an assistant’s change](../README.md) › Checking a turn and its facts

**Changing a remembered fact**

Server verifies the signed request → **Match the turn and its facts** → Recheck before saving

An assistant's correction depends on facts that somebody else could edit at any moment. This
source folder holds the code that ties a request to its original turn and to the exact
revisions the assistant saw. It also gives the caller a way to look for later events just
before saving or returning a receipt.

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

### Business logic

```mermaid
flowchart TD
  decision{"Do requester and revisions match?"} -->|Yes| yesPath["Continue to final check"]
  decision -->|No| noPath["Refuse the request"]
```

- The requester and the cited revisions must match the original turn.
- The turn must still be open and its facts current when the caller checks again.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) and the
[turn examples](../test/README.md).
