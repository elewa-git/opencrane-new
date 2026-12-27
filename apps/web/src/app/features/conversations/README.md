# Conversations

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Conversations

**Talking with colleagues and assistants**

Choose who to talk to → **Review recipients or payer** → Send the first message

A message to a colleague and a request to an assistant have different audiences. These
screens help a member see who will read a message before it goes out. For a private session
with a shared assistant, they also confirm which group pays.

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

Members reach these screens from the workspace, while the server checks access, records the
conversation and reports what happened to an earlier request.

[Direct chat](direct/README.md) shares the [workspace](workspace/README.md)
message box and close dialog. The
[Server chat routes](../../../../../server/src/chat/README.md) check access,
record the conversation and report the result of an earlier request.

### Business logic

```mermaid
flowchart TD
  decision{"Is this a colleague chat?"} -->|Yes| yesPath["Review the recipients"]
  decision -->|No| noPath["Check the assistant and payment source"]
```

- Colleague chats and private assistant sessions stay separate.
- The recipient list is available before a message is sent.
- If a session request is still pending, the member can check it before starting another
  one.

## How to run or test it

Run the chat screen and both pickers from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/**/*.spec.ts'
```
