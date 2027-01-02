# Creating a group assistant

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Creating a group assistant

**Setting up a shared assistant**

Open the owning group → **Choose model, access, payer** → Confirm the assistant

A shared assistant needs an owning group, a model, permissions and a payer. This part checks
which choices are available before an administrator creates one.

## What it is responsible for

Keep the draft during a temporary failure. Clear protected choices when any read loses
access. Check the original command before offering to try again.

## Main files

[The store](shared-assistant-admin.store.ts) uses the [shared assistant name
limits](../../../../../libs/protocol/agents/shared/README.md) for the draft and follows the
creation request.
[Choices](shared-assistant-choices.ts) read the owning group, other groups, assistants and
models. [Grant choices](grant-choices.ts) compare each permission by both resource kind and
identifier before the store retains it. [Draft types](shared-assistant-admin.types.ts) keep saved and editable values
separate.

## How it connects

The creation form supplies the group and shows the checked choices beside the draft.

The [creation form](../../../src/app/features/people/shared-assistants/README.md) supplies
the group ID. [Group requests](../groups/requests/README.md) supply the owner and possible
payers. [Shared assistant messages](../../../../../libs/protocol/agents/shared/README.md)
checks the replies before the store updates the screen.

### Business logic

```mermaid
flowchart TD
  decision{"Did any read lose access?"} -->|Yes| yesPath["Clear protected choices"]
  decision -->|No| noPath["Keep the draft"]
```

- A temporary failure keeps the draft.
- Losing access on any read clears protected choices.
- The original request is checked before another attempt is offered.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](shared-assistant-admin.store.spec.ts) check draft isolation and cancellation when
the administrator leaves.
