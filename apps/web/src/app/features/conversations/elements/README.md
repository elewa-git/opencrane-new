# Conversation controls

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Conversations](../README.md) › Conversation controls

**Writing in a conversation**

Open a conversation → **Write and attach files** → Read the reply

Whether someone is writing to a colleague or an assistant, the message box should work the
same way. These shared controls let people edit a draft, attach files and send with the
keyboard. They also ask for confirmation before a conversation is closed for good.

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

The assistant workspace and direct chat both use these controls, and each decides when
sending is available.

The [workspace](../workspace/README.md) and [direct chat](../direct/README.md)
decide when sending is available. The [close review](../../../../../state/conversations/controls/close-review.store.ts)
keeps the original request so the member can check a lost reply.

### Business logic

- Pressing Enter checks the current text and attachments before sending.
- Each file shows its progress and whether the conversation has received it.
- A member can cancel a permanent close, and a lost reply can be checked against the
  original request.

## How to run or test it

Run the keyboard tests and the close checks in the workspace from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/elements/*.spec.ts' --include='src/app/features/conversations/workspace/**/workspace*.spec.ts'
```
