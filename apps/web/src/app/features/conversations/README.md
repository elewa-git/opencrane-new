# Conversations

Before sending a message, a member can review the people who will see it.
A private session with a shared assistant has a separate choice of who pays.

## What it is responsible for

Keep a colleague chat separate from a private assistant session. Show the
recipient list before a message is sent. Let a member check a pending
session before starting another one.

## Main files

- The [conversation list](conversations.component.ts) opens recent and archived sessions.
  Its [phone menu](../../../../state/navigation/phone-menu.store.ts) closes
  when the person switches section.
- [Workspace controls](workspace/README.md) show suggestions, notices and tool activity.
- [Conversation controls](elements/README.md) handle the message box and close dialog.
- [Message formatting](markdown/README.md) displays text, links, code and diagrams.
- [Direct chat](direct/README.md) shows messages, manages participants and checks pending changes.
- [Recipients](recipients/README.md) lists colleagues and groups for a direct chat.
- [Shared assistants](shared/README.md) confirms the assistant and its paying group.

## How it connects

[Direct chat](direct/README.md) shares the [workspace](workspace/README.md)
message box and close dialog. The
[Server chat routes](../../../../../server/src/chat/README.md) check access,
record the conversation and report the result of an earlier request.

## How to run or test it

Run the chat screen and both pickers from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/**/*.spec.ts'
```
