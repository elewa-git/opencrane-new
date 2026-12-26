# Creating a group assistant

Check available models, permissions and payers before creating a shared assistant.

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

The [creation form](../../../src/app/features/people/shared-assistants/README.md) supplies
the group ID. [Group requests](../groups/requests/README.md) supply the owner and possible
payers. [Shared assistant messages](../../../../../libs/protocol/agents/shared/README.md)
checks the replies before the store updates the screen.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](shared-assistant-admin.store.spec.ts) check draft isolation and cancellation when
the administrator leaves.
