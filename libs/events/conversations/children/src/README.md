# Child conversation checks

Read the records connecting a parent message to work in a child conversation.

## What it is responsible for

Check references, participants, event ordering and who recorded the change.
The caller decides whether the person may request or publish work.

## Main files

- [Requests](child-request.ts) checks the original choices, failures and retries.
- [Request fields](child-request.types.ts) describes the checked choices available to workers.
- [Activation](child-activation.ts) checks the first input against creation and request positions.
- [Publication](child-publication.ts) checks a reviewed update and its source.

## How it connects

[Conversations](../../../../conversations/main/src/turns/children/README.md) checks live access.
The [registry](../../../main/src/registry.ts) includes the examples when validating saved changes.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) at the repository root.
