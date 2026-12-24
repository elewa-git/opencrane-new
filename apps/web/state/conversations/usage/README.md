# Who pays for the next message

Show the available payment choice and the name of a shared session’s payer.

## What it is responsible for

Keep the selected plan with the current chat. Discard a group name when
access changes, and refuse late replies from a previous session.

## Main files

The [usage modes](ai-usage.types.ts) identify which account to show.
The [usage state](ai-usage.ts) selects the applicable allowance and checks the
available choices. The [payer lookup](paying-group-name.store.ts) reads the current group name.

## How it connects

The [workspace](../../../src/app/features/conversations/workspace/README.md) reads
both values. The [account plan](../../account/plan/README.md) supplies usage readings.
The [assignment choices](../personal/personal-assignment.types.ts) and
[setup choices](../../../src/app/core/chat/README.md) distinguish a plan refusal from a spending limit.
A change of payment source does not submit a draft.

## How to run or test it

Run the [usage checks](../../../src/app/features/conversations/workspace/usage/README.md)
and the [panel navigation checks](../../../src/app/features/conversations/workspace/panel/README.md).
