# Memory choices in chat

Explain when a member can continue the current chat without using Memory.

## What it is responsible for

Show the explanation supplied by the workspace. Emit the member’s choice once
when they select the option. Leave sending the draft to the workspace.

## Main files

The [notice](memory-free-notice.component.ts) passes the choice back.
Its [template](memory-free-notice.component.html) shows the explanation and action.

## How it connects

The [workspace](../workspace.component.ts) connects the notice to
[conversation state](../../../../../../state/conversations/README.md),
which keeps the choice with the pending message.

## How to run or test it

Run the [workspace checks](../workspace.component.spec.ts) and the
[session checks](../session/README.md) before changing the notice.
