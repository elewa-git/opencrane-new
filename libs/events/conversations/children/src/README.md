# Child conversation checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Events](../../../README.md) › [Conversation events](../../README.md) › [Child conversation records](../README.md) › Child conversation checks

**Handing work to a separate chat**

Choose people and budget → **Check the linked records** → Start the child work

When work moves into a child conversation, readers need to trace it back to the message that
started it. These checks read the records that make that link. They cover the original
choices, the first input and any update shared with the parent.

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

### Business logic

- A retry must refer to an earlier failure.
- A reviewed update must identify its source, while the caller decides whether the person
  may request or publish work.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it) at the repository root.
