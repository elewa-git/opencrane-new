# Conversation controls

A member can write to a colleague or an assistant with the same keyboard controls.

## What it is responsible for

Let the sender edit a draft, choose files and send a message. Ask for confirmation
before permanently closing a conversation.

## Main files

The [message box](chat-composer.component.ts) checks the current text and attachments
when the sender presses Enter. The [upload store](../../../../../state/files/uploads/README.md)
reports each file’s progress and whether the conversation has received it.
The
[attachment menu](../../../../../state/conversations/controls/chat-controls.store.ts)
keeps its notice until the message box closes. The [close dialog](close/README.md)
gives the member a chance to cancel before sending the request.

## How it connects

The [workspace](../workspace/README.md) and [direct chat](../direct/README.md)
decide when sending is available. The [close review](../../../../../state/conversations/controls/close-review.store.ts)
keeps the original request so the member can check a lost reply.

## How to run or test it

Run the keyboard tests and the close checks in the workspace from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/elements/*.spec.ts' --include='src/app/features/conversations/workspace/**/workspace*.spec.ts'
```
