# One assistant chat

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › One assistant chat

**Chatting with an assistant**

Open the workspace → **Select a conversation** → Send and follow the reply

During a visit, a member may switch chats, attach a file and wait for an answer. This part
keeps the selected conversation, its draft and its reply together so that they stay matched.

## What it is responsible for

Load the signed-in member before selecting a saved session. Check a missing receipt before
resending. Clear private data when access ends, even if a previous read has yet to finish.

## Main files

The [session store](chat-session.store.ts) connects the current selection to its messages and files.
It asks [Protocol](../../../../../libs/protocol/conversations/main/src/session-defaults.ts)
for the initial mode after loading the kind of assistant on a saved conversation.

The [session list](session-list.store.ts) keeps the checked titles, the current page and
the outcome of following a saved link. History can refresh titles after a new message.

The [delivery store](../drafts/session-delivery.store.ts) checks messages and attachments
against the current visit before applying a receipt or opening a newly created chat.

The [turn store](session-turn.store.ts) shows replies and uploaded files from the current
transcript. Stop and the recovery notice follow the same active reply.

The [progress store](session-progress.store.ts) applies checked computer status and keeps
recovery details and reconnect announcements with the conversation.

The [delay store](session-delay.store.ts) counts down to a fresh read after a list failure.
It measures how long the current assistant has been starting or reconnecting.

## How it connects

The workspace provides one session store for each visit and shows what it holds.

The [workspace](../../../src/app/features/conversations/workspace/README.md) provides one store
per visit. [History](../history/README.md) follows saved messages. The [assignment](../personal/README.md)
checks personal access. [Requests](../requests/README.md) check replies before they reach the store.

### Business logic

- The signed-in member is loaded before any saved session is selected.
- A missing receipt is checked before a message is sent again.
- Private data is cleared when access ends, even if an earlier read is unfinished.

## How to run or test it

Run the [workspace session tests](../../../src/app/features/conversations/workspace/session/README.md).
Include a delayed reply, a busy computer and a switch to another conversation.
The [activity checks](../../../src/app/features/conversations/workspace/panel/workspace-activity.spec.ts)
advance the clock across the maintenance threshold.
