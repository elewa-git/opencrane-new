# Start a private session with a shared assistant

At `/workspace/shared`, a member chooses a shared assistant and confirms
the group that will pay. Only the member sees the private conversation.

## What it is responsible for

Show the last known list if a refresh fails and clear private details if
access is refused. Keep the original command and conversation ids until
Server confirms the session. A retry uses the same ids.

## Main files

- [The picker](shared-assistant-picker.component.ts) checks availability and follows the request.
- [The confirmation](shared-assistant-picker.component.html) names the assistant and paying group.

## How it connects

[Server](../../../../../../server/src/assistants/README.md) supplies the list.
The [chat routes](../../../../../../server/src/chat/README.md) check the
paying group again. The member enters the [workspace](../../../chat/README.md)
when both the conversation and access records reflect the saved change.

## How to run or test it

Run the [session tests](shared-assistant-picker.component.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/shared/*.spec.ts'
```
