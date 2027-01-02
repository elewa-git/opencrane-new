# Who pays for the next message

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Who pays for the next message

**Paying for assistant use**

Open a chat → **See who pays** → Send the next message

Before sending another message, a member may want to know whose allowance it will use. This
part shows the available payment choice and names the group paying for a shared session.

## What it is responsible for

Keep the selected plan with the current chat. Discard a group name when
access changes, and refuse late replies from a previous session.

## Main files

The [usage modes](ai-usage.types.ts) identify which account to show.
The [usage state](ai-usage.ts) selects the applicable allowance and checks the
available choices. The [payer lookup](paying-group-name.store.ts) reads the current group name.

## How it connects

The workspace displays the payer and allowance beside the current chat.

The [workspace](../../../src/app/features/conversations/workspace/README.md) reads
both values. The [account plan](../../account/plan/README.md) supplies usage readings.
The [assignment choices](../personal/personal-assignment.types.ts) and
[setup choices](../../../src/app/core/chat/README.md) distinguish a plan refusal from a spending limit.
A change of payment source does not submit a draft.

### Business logic

```mermaid
flowchart TD
  decision{"Is this a shared session?"} -->|Yes| yesPath["Show the paying group"]
  decision -->|No| noPath["Show the personal choice"]
```

- The selected plan stays with the current chat.
- Changing the payment source never sends a draft.
- A group name is removed when access changes, and late replies from an earlier session are
  refused.
- A refused plan is shown separately from a spending limit.

## How to run or test it

Run the [usage checks](../../../src/app/features/conversations/workspace/usage/README.md)
and the [panel navigation checks](../../../src/app/features/conversations/workspace/panel/README.md).
