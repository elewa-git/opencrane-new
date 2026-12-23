# Chat

This folder contains the workspace where people talk to their assistant, exchange messages with colleagues and find earlier conversations. People can also review requested tool actions, open files, read memory and watch the assistant's [computer](../../../../../GLOSSARY.md#computer).

## What it is responsible for

- Shows each model with its payment source. Open AI usage beside your name to see
  your ChatGPT limits or your organisation budget and spending by model. At a
  plan limit you can use an available reset in ChatGPT or switch to the organisation
  model if allowed. The draft waits for you to press Send.
- With a simulated provider,
  the open chat checks the result once after a test reply. The member can then
  choose a confirmed ChatGPT plan or check again if unsure. The chosen offer
  stays with the draft and its retries. After a refusal or lost reply, even on the first test,
  the chat checks access and restores the text without replacing a newer draft.
  A failed test leaves the plan unconfirmed. Show the recovered draft while the
  member chooses how to pay. Keep editing and sending locked until they choose.
  If the plan disconnects or the member signs in again, the workspace checks
  access before the member can choose how to pay for the draft.
- Shows what is missing before a personal chat can start. Shared sessions honour read-only restores.
- Keeps unsent text and confirmed attachments with the right session until the page closes. Wait for the file delivery record to load again before sending. A failed upload needs a new attempt after switching sessions.
- Runs assistant sessions at `/workspace`, with replies shown as they arrive, uploads, file previews and tool activity. Stop asks the assistant to end its reply; it waits for confirmation, keeps partial text and preserves real failure messages. A budget stop explains the spending limit. The notice shows a reset time only when that limit has one.
- Explains when a saved message waits for assistant service maintenance beyond a normal computer start. The notice returns to computer startup when the service is ready.
- Checks the original send for a short time when its reply is lost or malformed. The message
  appears as saved once the server confirms it. If the result stays unknown, the
  workspace keeps the draft and lets the sender check again.
- Runs colleague chats at `/workspace/direct`. One colleague makes a direct chat; several make a group chat. The first message creates the chat after recipient review. A typed `@agent` stays ordinary text. A person can review their own saved group message before asking a shared assistant to work on it. The first audience includes people who could see that message. The review shows the checked paying group name. Saved means recorded by the server, rather than delivered to a person.
- Shows Recent and Archived at `/workspace/conversations`, with title search, more results and saved links. A missing chat leaves the authorised list available. Archiving a colleague chat changes only that person's list; the chat stays readable and can receive messages.
- Shows one completed welcome in Recent or Archived according to that person's saved
  choice. Opening it shows the completed welcome page without a message box.
- Reviews a permanent close in colleague chats and assistant sessions when the server
  allows it. A closed chat keeps its saved history and files, with a read only notice
  in place of the message box.
- Opens assistant sessions at the newest messages. Scrolling up loads older messages and keeps
  the visible message in place. Reconnecting starts after the newest saved position.
- Offers three editable starting points in an empty personal draft. Choosing one fills and focuses the message box. The member can change the text or clear it to see the suggestions again. Only sending starts the session. Browse apps opens My tools in a new tab so the current draft stays on this page.
- Tells the member when an admin needs to finish setup before they can connect an app.
- Opens new assistant drafts after the member's identity and session list first load successfully. Keeps the requested session address through retries. A draft can show live replies while an earlier transcript read finishes. An assistant assigned later appears without a reload. Keeps drafts with their conversations, resumes live updates from the last saved position and records the read place in colleague chats once new messages are visible. Lost access clears messages, drafts, names and files, including late replies.
- Keeps new messages in a colleague chat visible when a slower history request
  finishes. Losing access clears the conversation. If someone leaves and rejoins
  during the read, the chat drops messages from before they rejoined.
- Reviews recipients and participants. More than three recipients require a full review before sending. A group chat's creator manages other participants and stays in the chat; others can leave. Company group membership and chat participants are separate lists.
- Shows tool reviews to participants while only the requester can allow once, deny, or save Block. A personal Ask under an
  admin Allow also offers Allow always. Saved choices appear in My tools. Missing review fields are named. Saved decision, use and end times remain visible; closing a session clears its approval cards. Native consent refusals show their saved reference and grant no permission.
- Shows plain labels for recognised computer commands and a neutral label for older or unknown commands. A current member can expand a line in the transcript or Activity panel to see its masked command when one was saved. Older lines show only their label. The Activity panel puts the newest action first while the chat stays in time order. Expanded details show the saved result, time and technical reference. Approval reviews and native consent refusals keep their drawers.
- Opens private sessions with a group's shared assistant at `/workspace/shared`. The person confirms the paying group, whose budget pays for the work. A reader can watch the assistant's computer from the chat. If the group keeps its name private, the chat stays open. Team work is private by default; the [memory-free](../../../../../GLOSSARY.md#memory-free-turn) choice applies to one turn, uses shared disk and receives no earlier private context.

## Main files

| File | What it does |
| --- | --- |
| `workspace.ts`, `workspace.html`, `draft-welcome.*`, `composer.*` | Draw the assistant workspace, side panel and message box. |
| [chat-session-http.ts](chat-session-http.ts) and its [command types](chat-session-http.types.ts) | Check each Server reply with [Protocol](../../../../../libs/protocol/main/README.md) before the workspace clears a draft. |
| `chat-session*.ts`, `chat-state.ts`, `turn-failure.ts`, `chat-announcement.ts` | Load history, send messages with files, derive reply status and announce new activity. |
| `direct-chat-display.ts` | Format names and times, announce new messages and handle focus and scrolling. [Transcript decisions](../../../state/conversations/direct/transcript.ts) choose which rows remain visible. |
| [Direct chat requests](../../../state/conversations/direct/chat-api.ts) and [request types](../../../state/conversations/direct/chat-api.types.ts) | Check each reply before showing a conversation or confirming a command. |
| [Direct chat](direct-chat.ts), [template](direct-chat.html) and [recipient picker](../features/conversations/recipients/README.md) | Display colleague and group chats. Keep focus, scrolling and the browser address with this screen. |
| [Child review](../../../state/conversations/direct/child-review.store.ts) | Check the audience and payer before asking an assistant to work on a group message. The screen keeps the button that opened the review. |
| `close-review-dialog.*` | Ask for confirmation and return focus. [Conversation state](../../../state/conversations/close-review.store.ts) checks the original request. |
| `conversations.ts`, [conversation list](../../../state/conversations/conversation-list.store.ts) | Show Recent and Archived chats and find saved links. |
| `conversations-data.ts`, [read marker](../../../state/conversations/read-marker.store.ts) | Resume assistant sessions and save the last message read. |
| [Direct chat state](../../../state/conversations/direct/README.md) | Keep each visit’s requests, drafts and live messages together. [Visit tests](direct-chat-lifetime.spec.ts) check that replies arriving after navigation or sign-out cannot restore protected content. |
| [Approval cards](../features/tools/approvals/README.md), `tool-activity-line.*` | Show tool reviews, personal choices, decisions, saved times and safe activity details. |
| `upload.ts`, `upload-batch.ts`, `file-*.ts`, `conversation-file-card.*`, `screenshot-capture.ts`, `capture-status.*` | Upload attached and dropped files, retry failures, preview and download files, and track screenshot saves. |
| [Shared assistant picker](../features/conversations/shared/README.md), `recovery-notice.*`, `memory-free-notice.*`, `budget-stop-notice.*` | Explain shared sessions, recovery, privacy choices and spending stops. |

### Direct chat tests

The main conversation suites share a [fixture](../../../test/support/direct-chat-fixture.ts)
that starts afresh for each scenario. The [page tests](direct-chat.spec.ts) cover sending, recovery and
saved links. The [participant tests](direct-chat-participants.spec.ts) cover joining
and leaving. [Draft and connection tests](direct-chat-recovery.spec.ts) cover interrupted
reads and reconnects. [Assistant reviews](direct-chat-child-review.spec.ts) cover the
audience and payer. The [visit tests](direct-chat-lifetime.spec.ts) hold replies past
a switch of chat or a sign-out.

### Replies and Stop

Personal sessions can receive a private reply in page memory, outside saved messages.
It appears as safe Markdown. Its matching clearance, Stop, a replaced connection
or leaving the session removes it. Signing out in another tab also removes it.
Returning tabs check their session again. Reconnecting cannot recover the reply.
Clearing a reply removes its diagrams and cancels drawing still in progress.
Keyboard focus moves to the conversation if a removed reply control had focus.

Assistant replies show Markdown headings, lists, quotes, inline formatting and code.
Code blocks have a copy button. Members' messages use the same inline formatting
and safe links, while headings and lists stay as typed.
Bare HTTPS and `www.` addresses and email addresses become links. Trailing punctuation
stays outside the link. Web and email links open in a new tab. Links to this app
open the requested page without reloading the website. Shared workspace paths,
written bare or as Markdown links, open that file's preview. Other local file links
show a plain note without a link or path. In an assistant reply, Share asks the
assistant to send a fresh copy to the chat. It waits until the message box is clear
and the session can accept a request. The normal file checks still apply.
Unsafe schemes stay text.
Code spans and blocks keep addresses as code. Long links wrap on phones.
HTML stays text. Mermaid diagrams appear as images once their code block closes.
Drawing happens in a separate browser document with network access blocked.
An unfinished, oversized or unsupported diagram keeps its source and copy button. Citations still open the existing preview.

After Stop, the workspace says “Stopping…” while it waits for an ending report.
After ten seconds without an ending report, it says “Stop not confirmed”.
The reply stays active and Stop can be tried again. A confirmed stopped reply keeps
its partial text and shows its stopped outcome both live and after reload.
A refused model grant shows “You no longer have access to this model. Ask an admin.”
A model error shows “Reply incomplete”. The provider may have processed the request.
Other failures still show “Reply failed”, even when Stop was requested.
A reply whose output was lost stays incomplete; recovery pauses sending and explains why.

### Tool reviews and details

Just before sending an approval or denial, the website finds the latest card by its
saved id. It checks that the request is still open, that the person is the requester,
and that the fields and decision controls still allow that action.

A review stopped by a spending limit stays readable without decision controls,
including after the approval is cancelled. Cancelled cards show the saved reason,
or explain that no reason was recorded. A used card stays on one collapsed line;
its uncertain result and Check status action appear inside its details.
Earlier saved uses remain visible while an approved retry waits to be used again.
Expiry shows the original expiry time and labels the saved end time separately.
The website never invents a missing time from the browser clock.

A native consent refusal shows its saved request reference and server name when known.
It grants no tool permission. Opening its details checks the saved conversation history again.
A reply from an earlier or closed opening cannot change the current drawer.
A failed check keeps the last safe summary and says the check failed.
Closing a session clears approval cards and open approval details; late replies cannot
bring them back.

### Colleague chats and saved lists

Colleague search includes later result pages. Choosing a company group reads its current
members for recipient review. If membership changes before the first send, the person
must choose the group again and review its members. A group message shows its saved
author, using a colleague name when the current colleague list supplies one.
Participant lists mark colleagues who have left the company as removed.
When a closed group has a participant without a current name, the list says
“Former colleague” and offers no participant changes.
Phones show the participant list with a Back button.

The first send keeps recovery information on screen until its result is known.
A lost reply keeps its original request reference for a status check. Workspace links
stay on the page while the request is unresolved. The same applies to participant
changes and archiving: Recent, Archived, Back and chat selection stay blocked until
the original change can be checked.

A closed live connection cancels an outstanding message read. Reconnecting reads saved
messages again before resuming updates from their last position, then refreshes the
current participants. If saved messages are still being applied, the page briefly retries
the read. Each live connection subscribes once, meaning it asks for that conversation's
updates once. Refreshing after a send keeps that subscription. A busy-server closure
also allows reconnection.

The read place is saved only after all current messages have appeared in a visible
tab near the newest message. Only saved human messages and completed assistant messages
qualify. Direct, group and assistant transcripts use the same read marker. Lost access clears
protected content and moves keyboard focus to the lock notice. Phone headers keep every
chat action visible.

A saved chat link missing from the first page searches Recent and then Archived.
If either list changes during that search, the website starts again at Recent page one
once. Another change offers Retry. Group chat headers use the full saved title.
The assistant workspace does not yet offer archiving from its header.

### Files and screenshots

On desktop screens, dropping files onto the conversation or message box starts the
same upload as Attach. The message box says “Drop files to add them” during a file
drag, with a polite screen reader announcement. Files upload in order. A failed file
keeps its plain reason and Retry upload on a removable chip while later files continue.
The message box stays open for typing. Send and Enter wait for accepted files to
reach the workspace. If the virus list is overdue, the file carries a warning
through upload and delivery. It can still be sent. The chat and Files show which
files were scanned with an outdated list. One saved message holds its text and files together. It can
contain files without text. Sending clears the chips. Retry and Remove keep a minimum 44 × 44 pixel touch target
on phones and desktop screens. Remove also cancels an upload in progress. Phones keep Attach.

Uploads stay pending while the server prepares the saved file list and delivers the
file to the workspace. A chip shows Preparing files… until delivery, then Ready
and Send become available together. Leaving the page cancels the file-list checks.
If a screenshot save reply is lost, the website checks Files before offering another
action. The viewer and chat show the same save status and keep keyboard focus while
Files are checked. A saved screenshot appears in the transcript and Files with its
name and capture details. Its preview shows the image and offers download.
Uploaded and assistant images also appear as thumbnails in their chat cards.
Opening one uses the same preview. SVG files appear only as images or downloads.
Failed saves, scan refusals, failed previews and access changes have separate messages.

## How it connects

[Core](../core/README.md) carries live updates from [the server](../../../../server/README.md).
The [file preview](../features/files/preview/README.md) displays files the member may open.
The [personal connection notice](../features/tools/personal/README.md) links to My tools.
The workspace embeds [Memory](../features/memory/README.md) and [Live view](../features/computers/live-view/README.md),
and uses [shared controls](../ui/README.md).
Uploads are unavailable in private shared-assistant sessions. Keyboard shortcuts, phone
menus, focus restoration and reduced motion are supported.
[Detailed behaviour and checks](../../../README.robot.md#chat-workspace) include retry
rules and the distinction between browser checks and a fresh-install check.

Browse [all website pages and shared controls](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/chat/*.spec.ts'
```
