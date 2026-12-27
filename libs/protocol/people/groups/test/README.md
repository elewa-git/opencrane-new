# Group message examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Group membership](../README.md) › Group message examples

**Managing group membership**

Write an example change → **Test the group checks** → Fix any unsafe result

A membership change should affect one group and leave private information closed. These
examples cover directory rows, name limits, additions and removals, including permissions
that finish updating before the directory. A failure could mean that a request can pick a
different group, that private access slips into a group row, or that progress is misread.

## What it is responsible for

Accept additional fields on replies while rejecting extra fields on a change.

## Main files

[Group examples](groups.test.ts) cover directory rows, name limits, additions and removals.
They check that an update to permissions can finish before the directory catches up.
[Command requests](group-command.test.ts) reject bodies that try to choose another group.

## How it connects

Contributors run these examples after changing the group checks, with no account or running
service needed.

Vitest passes each example to the [group checks](../src/groups.ts).
No account, identity provider or event store is required.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/groups/test` at the root.
