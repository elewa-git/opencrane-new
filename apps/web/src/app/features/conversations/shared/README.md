# Start a private session with a shared assistant

At `/workspace/shared`, a member chooses a shared assistant and confirms
the group that will pay. Only the member sees the private conversation.

## What it is responsible for

Show the latest available list, explain when the computer can start and
return focus to the member's choice after cancellation. On a lost reply,
offer a status check before the member tries the same request again.

## Main files

- [The picker](shared-assistant-picker.component.ts) displays each choice and opens the confirmed session.
- [Dialog focus](../../../../../state/dialogs/README.md) remembers the selected row and cancels pending focus when the member leaves.
- [The confirmation](shared-assistant-picker.component.html) names the assistant and paying group.

## How it connects

The [session store](../../../../../state/conversations/shared/shared-session.store.ts)
loads the list from [Server](../../../../../../server/src/assistants/README.md)
and clears private details if access is refused. The picker uses the
[public computer status](../../../../../../../libs/protocol/computers/inventory/src/status.ts)
to explain when the assistant can start.
The [chat routes](../../../../../../server/src/chat/README.md) check the
paying group again. The member enters the [workspace](../workspace/README.md)
when both the conversation and access records reflect the saved change.

## How to run or test it

Run the [session tests](shared-assistant-picker.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/shared/*.spec.ts'
```
