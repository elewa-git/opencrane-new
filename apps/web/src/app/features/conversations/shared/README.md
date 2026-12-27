# Start a private session with a shared assistant

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Conversations](../README.md) › Start a private session with a shared assistant

**Working with a shared assistant**

Choose a shared assistant → **Confirm the paying group** → Enter the private workspace

A team may share an assistant while each member still needs a private place to work with it.
This screen lists the available assistants and names the group that will pay before a
session starts. Only the member sees the private conversation.

## What it is responsible for

Show the latest available list, explain when the computer can start and
return focus to the member's choice after cancellation. On a lost reply,
offer a status check before the member tries the same request again.

## Main files

- [The picker](shared-assistant-picker.component.ts) displays each choice and opens the confirmed session.
- [Dialog focus](../../../../../state/dialogs/README.md) remembers the selected row and cancels pending focus when the member leaves.
- [The confirmation](shared-assistant-picker.component.html) names the assistant and paying group.

## How it connects

Members use this picker to open a session, and the workspace appears once both the
conversation and its access records show the saved change.

The [session store](../../../../../state/conversations/shared/shared-session.store.ts)
loads the list from [Server](../../../../../../server/src/assistants/README.md)
and clears private details if access is refused. The picker uses the
[public computer status](../../../../../../../libs/protocol/computers/inventory/src/status.ts)
to explain when the assistant can start.
The [chat routes](../../../../../../server/src/chat/README.md) check the
paying group again. The member enters the [workspace](../workspace/README.md)
when both the conversation and access records reflect the saved change.

### Business logic

```mermaid
flowchart TD
  decision{"Was the reply received?"} -->|Yes| yesPath["Open once records agree"]
  decision -->|No| noPath["Check status before retrying"]
```

- The paying group is checked again by the server when the session is requested.
- A lost reply leads to a status check before the same request can be tried again.
- Cancelling returns focus to the chosen assistant, and refused access clears private
  details.
- The screen explains when the assistant's computer can start.
- The assistant uses one computer across its chats, so its desktop may show work from other
  sessions.

<details>
<summary>Technical details</summary>

At `/workspace/shared`, a member chooses a shared assistant and confirms
the group that will pay. Only the member sees the private conversation.

</details>

## How to run or test it

Run the [session tests](shared-assistant-picker.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/shared/*.spec.ts'
```
