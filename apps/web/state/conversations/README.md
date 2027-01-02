# Conversation state

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Conversation state

**Holding a conversation**

Choose people or an assistant → **Send and follow messages** → Reopen, archive or close the chat

A person starting a chat needs to know who will receive the message and, with a shared
assistant, which group will pay. The website keeps those choices, the draft and the messages
together for each conversation. It also helps when a reply is lost on the way back.

## What it is responsible for

Keep the group's saved position alongside the reviewed people. A list of
group names alone cannot tell the sender who will receive the message.

Keep the assistant, payer and original request ids together. A status check
only reads the saved change. If the reply was lost, only the member can ask
to send the same request again.

## Main files

[Saved conversation changes](../../../../libs/protocol/conversations/transcript/README.md) identify the event
that confirms a submitted command. They keep a message receipt distinct from
the creation of a new conversation.

The [composer modes](session-mode.types.ts) come from the Protocol defaults.
A saved turn can show the mode it used. The server still checks each new request.

Each [chat control](controls/chat-controls.store.ts) has its own lifetime. Closing the
attachment menu keeps the composer notice. Expanding one tool leaves the
other rows alone. Opening AI usage starts the budget feed for that button.
The ring keeps updating after the dialog closes.

The [workspace panel](workspace/workspace-panel.store.ts) remembers the desktop choice
when a narrow screen needs a temporary drawer. It holds each session search,
preview path and current tab. A change of chat discards the path. Losing
access also clears the search and closes the phone controls.

[Session drafts](drafts/session-drafts.store.ts) keep text and attachments with the right
conversation. [Assistant assignment](personal/personal-assignment.store.ts) watches for a
personal assistant when starting a draft. [Session search](list/session-search.ts)
filters the saved list, while [session details](conversations-data.ts)
pick the assistant, payer and title.

The [assistant session](session/README.md) loads the member and their chats.
It owns the draft, access checks and socket for one workspace. On access loss it
clears private content and ignores late replies. [AI usage](usage/ai-usage.ts) follows
the chosen plan. [File sharing](files/file-sharing.ts) asks the assistant for a new
copy through the usual message flow without overwriting an existing draft.

[Assistant history](history/chat-history.store.ts) loads the newest page first. It keeps
live replies aside during a read so the member sees each saved message once.
After a rebuild it replaces rows from the previous history. The
[session](history/chat-history.types.ts) keeps the visit number and checks access.
Leaving and reopening the same conversation still starts a new visit.

[Stop](progress/chat-session-stop.store.ts) checks the original command after a lost reply.
The [activity panel](workspace/activity-panel.store.ts) keeps an expanded action with its
conversation, even when another session uses the same tool id. It follows
the [selected request](workspace/workspace.types.ts) through a history refresh. A late
reply cannot replace a newer check or reopen a dismissed request.
[Tool announcements](turns/chat-announcement.ts) wait until the conversation is ready
so a reader does not hear old actions again on reconnect.

[Assistant chat requests](requests/chat-session-http.ts) check each reply with Protocol.
When a send might have succeeded, the workspace looks up the original message
before offering to retry it. The [command types](requests/chat-session-http.types.ts)
keep the conversation and the saved request together.

The [reply display types](markdown/README.md) describe the diagram
renderer and keep copy feedback with the original code block.
[Clipboard feedback](markdown/reply-clipboard.store.ts) applies only to the same block
and source text. Each [diagram](markdown/diagram.store.ts) starts drawing once its
closing marker arrives. A warning about the text limit leaves the source
visible. An old drawing cannot replace a newer one.
[Cancellation](markdown/cancellation/until-aborted.ts) releases the page when a reply disappears while
the browser is copying its text or drawing a diagram.

A [private reply](personal/private-reply.store.ts) belongs to one live turn in the member's
personal session. Closing the conversation or losing the connection clears it.
[Upload availability](files/chat-session-upload.ts) tells the composer when it can
offer another file. [Computer status](progress/chat-session-status.ts) tells the person
when sending can resume. If several [reasons for waiting](progress/chat-session-status.types.ts)
apply, the queued message comes first, then startup, then reconnection.
A shared assistant can charge a group without sharing
the group's name. The [name lookup](usage/paying-group-name.store.ts) clears the old name
as soon as the group or access changes.

The [close review](controls/close-review.store.ts) lets a member close a conversation
when Server allows it. It keeps the [original command](controls/close-review.types.ts)
in the current browser tab. If the reply is lost, the member can check the
same command without sending it again. Closing one conversation leaves its
related conversations alone. Dismissing the dialog hides the question. A
pending command stays available for a status check in the same tab.

The [read marker](history/read-marker.store.ts) saves which message the person last
saw in a direct, group or assistant chat. It keeps separate positions for
each time the person joined. It checks an uncertain save before posting
another one.

[Direct and group chat](direct/README.md) reads the authorised conversation,
checks membership changes and confirms a saved message by its receipt.

The [conversation list](list/conversation-list.store.ts) loads Recent or Archived
conversations and earlier welcomes. Searching again cancels the previous
read. When a saved link is missing from the current page, the same reader
checks both sections. [List types](list/conversation-list.types.ts) distinguish
a changed list from a loss of access. The [pending message](requests/pending-message.types.ts)
keeps the id, text, files and choices the person submitted.

The [transcript](turns/chat-state.ts) keeps [turns and tool activity](turns/chat-state.types.ts) together.
The author is the current reader, a colleague or the assistant.
The transcript turns saved rows into messages, tool activity
and attachments. It retains partial text when the sender stops an answer.
[Failure messages](turns/turn-failure.ts) explain interrupted turns without exposing
private provider details. The [transcript tests](turns/chat-state.spec.ts) replay
completed and interrupted turns.

[Live updates](direct/updates/direct-update.ts) let the assistant workspace and direct chat
ask for messages from the last visible position. Each request names the
conversation and the generation of saved rows the screen has already seen.
Direct chat keeps messages for the selected conversation.
Access refusals take priority. A gap or a different generation asks the page to
load history again. The [live connection](../connection/README.md) checks
incoming messages before the page decides where each row belongs.
An addition or removal with a string member ID also updates the participant
list. Without a usable ID, the row stays in the transcript and the list stays
as it was. A removed viewer loses access before the row can appear.

The [read states](read-state.types.ts) track one list, transcript or
colleague search request. A failed request can be retried while the page still has access.

[Recipient types](direct/recipients/recipient-picker.types.ts) describe the selected people,
the group list and the membership the sender reviewed.
The [recipient store](direct/recipients/recipient-picker.store.ts) loads each page of groups and
keeps individual choices if it cannot confirm a group. It cancels pending
reads when the member leaves.

[Assistant selection](shared/session-assistants.ts) uses the same list and eligibility
check for a private session and work requested from a group chat. Both require
current permission and exclude retired assistants using the
[computer status names](../../../../libs/protocol/computers/inventory/src/status.ts).

The [shared session store](shared/shared-session.store.ts) keeps the choices and
the [stage of a pending request](shared/shared-session.types.ts) until the session
opens, the member loses access or the screen closes.

## How it connects

The recipient picker, direct chat and assistant workspace all read from here, and the server
checks each new request again.

The [recipient picker](../../src/app/features/conversations/recipients/README.md) and
[direct chat](../../src/app/features/conversations/direct/direct-chat.component.ts) use the same selection.
[Protocol](../../../../libs/protocol/chat/participants/src/participants.ts) checks the replies from Server.
Server checks the group position again before saving the first message.

The [assistant picker](../../src/app/features/conversations/shared/README.md)
shows the group that pays. The store reads the
[assistant list](../../../../libs/protocol/agents/shared/src/shared-assistants.ts)
and checks the saved command through Server's [chat routes](../../../server/src/chat/README.md).
The picker opens the workspace once both content and access are current.

### Business logic

```mermaid
flowchart TD
  decision{"Was the original request saved?"} -->|Yes| yesPath["The saved result is used"]
  decision -->|No| noPath["The member may choose to resend"]
```

- A sender can review a group's actual members before sending the first message.
- A group can pay for a private assistant session without receiving its transcript.
- When a reply is lost, a status check reads the saved change. Only the member can ask to
  send the same request again.
- Losing access clears private content, and late replies are ignored.

## How to run or test it

Run the picker and [session recovery tests](shared/shared-session.store.spec.ts) from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/recipients/*.spec.ts'
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/conversations/**/*.spec.ts'
```
