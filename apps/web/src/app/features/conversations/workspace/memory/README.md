# Memory choices in chat

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Memory choices in chat

**Sending a message to an assistant**

Write a message → **Choose to continue without Memory** → Send the draft

Sometimes a member can carry on with a chat without using Memory. This notice explains the
situation and lets them make that choice before their message goes out.

## What it is responsible for

Show the explanation supplied by the workspace. Emit the member’s choice once
when they select the option. Leave sending the draft to the workspace.

## Main files

The [notice](memory-free-notice.component.ts) passes the choice back.
Its [template](memory-free-notice.component.html) shows the explanation and action.

## How it connects

The workspace supplies the explanation and passes the answer to the conversation state,
which keeps it with the pending message.

The [workspace](../workspace.component.ts) connects the notice to
[conversation state](../../../../../../state/conversations/README.md),
which keeps the choice with the pending message.

### Business logic

```mermaid
flowchart TD
  decision{"Continue without Memory?"} -->|Yes| yesPath["Keep choice with message"]
  decision -->|No| noPath["Leave choice unset"]
```

- Selecting the option records the choice once.
- The draft stays with the workspace, which remains responsible for sending it.

## How to run or test it

Run the [workspace checks](../workspace.component.spec.ts) and the
[session checks](../session/README.md) before changing the notice.
