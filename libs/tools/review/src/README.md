# Tool review source

Use this code when an administrator changes the tools offered to assistants.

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

[Projections](../../../projections/main/src/tool-policy.ts) applies the saved choices.
[Membership](../../../people/main/src/membership/ownership/ownership.ts) and [Authz](../../../authz/main/src/checks/authority.ts)
confirm that the administrator can still make a change.

## How to run or test it

Run the [review and publication tests](../README.md#how-to-run-or-test-it).
