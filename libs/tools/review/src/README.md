# Tool review source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Review and publish tools](../README.md) › Tool review source

**Choosing tools for assistants**

Administrator picks a tool → **Check and save the choice** → Gateway list is prepared

When an administrator changes the tools offered to assistants, the choice has to match the
version they reviewed. This code checks that version, saves the change and uses the saved
choices to prepare the list Agent Gateway may install.

## What it is responsible for

Check the reviewed version before saving a change. Use the saved choices to
prepare the list that Agent Gateway may install.

## Main files

- [Choices](choices.ts) reads a server's saved policy without loading the command writer.
- [Policy](tool-policy.ts) checks reviews, changes a mode and recovers saved receipts.
- [Publication](publication.ts) prepares each server entry and calculates its digest.
- [Checked change](hosted-tool-command.types.ts) describes the command and its original evidence.
- [Writer](hosted-tool-command.ts) checks access before a conditional append.

## How it connects

Membership and permission checks confirm that the administrator can still make the change.
Once saved, the choice is applied to the tables that other parts of OpenCrane read.

[Projections](../../../projections/tools/policy/src/tool-policy.ts) applies the saved choices.
[Membership](../../../people/main/src/membership/ownership/ownership.ts) and [Authz](../../../authz/main/src/checks/authority.ts)
confirm that the administrator can still make a change.

### Business logic

- Access is checked before a change is added to the record.
- Saved receipts let the same author recover the earlier result by repeating the same
  request.

## How to run or test it

Run the [review and publication tests](../README.md#how-to-run-or-test-it).
