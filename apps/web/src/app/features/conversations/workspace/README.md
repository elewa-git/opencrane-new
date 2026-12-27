# Assistant workspace

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Conversations](../README.md) › Assistant workspace

**Working with an assistant**

Choose or start a chat → **Send work to the assistant** → Review replies and actions

This is where a member gives an assistant a task, such as summarising an attached file, and
follows the work. They can start from a suggestion or write their own message, and nothing
is sent until they press Send. Earlier conversations, files, memory and tool activity are
close at hand.

## What it is responsible for

- Shows **Failed** in the session list when a turn is lost. The
  [label lookup](../../../../../state/presentation.ts) uses **Open** for a
  status without a display label.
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
- Shows Recent and Archived at `/workspace/conversations`, with title search, more results and saved links. A missing chat leaves the authorised list available. Archiving a colleague chat changes only that person's list; the chat stays readable and can receive messages.
- Shows one completed welcome in Recent or Archived according to that person's saved
  choice. Opening it shows the completed welcome page without a message box.
- Reviews a permanent close in colleague chats and assistant sessions when the server
  allows it. A closed chat keeps its saved history and files, with a read only notice
  in place of the message box.
- Opens assistant sessions at the newest messages. The
  [history store](../../../../../state/conversations/history/chat-history.store.ts) loads earlier
  messages as the member scrolls up. The workspace keeps the visible message in
  place. Reconnecting starts after the newest saved position.
- Offers three editable starting points in an empty personal draft. Choosing one fills and focuses the message box. The member can change the text or clear it to see the suggestions again. Only sending starts the session. Browse apps opens My tools in a new tab so the current draft stays on this page.
- Tells the member when an admin needs to finish setup before they can connect an app.
- Opens new assistant drafts after the member's identity and session list first load successfully. Keeps the requested session address through retries. A draft can show live replies while an earlier transcript read finishes. An assistant assigned later appears without a reload. Keeps drafts with their conversations, resumes live updates from the last saved position and records the read place in colleague chats once new messages are visible. Lost access clears messages, drafts, names and files, including late replies.
- Shows tool reviews to participants while only the requester can allow once, deny, or save Block. A personal Ask under an
  admin Allow also offers Allow always. Saved choices appear in My tools. Missing review fields are named. Saved decision, use and end times remain visible; closing a session clears its approval cards. Native consent refusals show their saved reference and grant no permission.
- Shows plain labels for recognised computer commands and a neutral label for older or unknown commands. A current member can expand a line in the transcript or Activity panel to see its masked command when one was saved. Older lines show only their label. The Activity panel puts the newest action first while the chat stays in time order. Expanded details show the saved result, time and technical reference. Approval reviews and native consent refusals keep their drawers.
- Opens private sessions with a group's shared assistant at `/workspace/shared`. The person confirms the paying group, whose budget pays for the work. A reader can watch the assistant's computer from the chat. If the group keeps its name private, the chat stays open. Team work is private by default; the [memory-free](../../../../../../../GLOSSARY.md#memory-free-turn) choice applies to one turn, uses shared disk and receives no earlier private context.

## Main files

| File | What it does |
| --- | --- |
| [Session panel](panel/content/README.md) | Show files, activity and memory on the desktop or in a drawer. |
| [Workspace styles](workspace.component.css) and [grid](workspace-layout.css) | Arrange the transcript and side panels at each screen width. |
| [Header](header/README.md) | Show session status, a waiting decision and controls for the menu and panel. |
| [Session navigation](navigation/README.md) and [shared styles](elements/README.md) | List saved sessions and show account actions in the rail or phone menu. |
| [Workspace](workspace.component.ts), [template](workspace.component.html), [draft suggestions](welcome/draft-welcome.component.ts) and [message box](../elements/README.md) | Draw the assistant workspace, side panel and message box. |
| [Chat requests](../../../../../state/conversations/requests/chat-session-http.ts) and their [command types](../../../../../state/conversations/requests/chat-session-http.types.ts) | Check each Server reply with [Protocol](../../../../../../../libs/protocol/main/README.md) before the workspace clears a draft. |
| [Assistant session](../../../../../state/conversations/session/chat-session.store.ts), [transcript](../../../../../state/conversations/turns/chat-state.ts), [announcements](../../../../../state/conversations/turns/chat-announcement.ts) | Load history, send messages with files, derive reply status and announce new activity. |
| [Assistant session state](../../../../../state/conversations/README.md) | Check upload availability and keep private replies and paying group names tied to the selected chat. |
| [Direct chat](../direct/README.md) | Share the message editor and close dialog with the colleague chat screen. |
| [Close dialog](../elements/close/close-review-dialog.component.ts) | Ask for confirmation and return focus. [Conversation state](../../../../../state/conversations/controls/close-review.store.ts) checks the original request. |
| [Conversation screen](../conversations.component.ts), [conversation list](../../../../../state/conversations/list/conversation-list.store.ts) | Show Recent and Archived chats and find saved links. |
| [Session details](../../../../../state/conversations/conversations-data.ts), [read marker](../../../../../state/conversations/history/read-marker.store.ts) | Resume assistant sessions and save the last message read. |
| [Approval cards](../../tools/approvals/README.md), [activity row](activity/tool-activity-line.component.ts) | Show tool reviews, personal choices, decisions, saved times and safe activity details. |
| [Uploads and screenshots](../../../../../state/files/README.md), [file cards](../../files/README.md), [capture status](../../computers/capture-status.component.ts) | Upload attached and dropped files, retry failures, preview and download files, and track screenshot saves. |
| [Shared assistant picker](../shared/README.md), [recovery](recovery/recovery-notice.component.ts) and [Memory notices](memory/memory-free-notice.component.ts), [spending stop](../../models/spending/stops/budget-stop-notice.component.ts) | Explain shared sessions, recovery, privacy choices and spending stops. |

The [focus store](../../../../../state/conversations/workspace/workspace-focus.store.ts)
remembers where to return after an interruption. The component moves focus only
when the target is visible and the member has not chosen another control.

The [scroll store](../../../../../state/conversations/workspace/transcript-scroll.store.ts)
holds the visible position while earlier messages arrive. The component measures
the transcript and restores that position after the browser draws the messages.

The [session panel](../../../../../state/conversations/workspace/workspace-panel.store.ts)
keeps its desktop preference separate from the temporary drawer on a phone.
The workspace reports window changes and restores focus when the drawer closes.

The [activity panel](../../../../../state/conversations/workspace/activity-panel.store.ts) tracks the expanded action for this
session. The workspace keeps the original button for focus. The panel only
uses the latest detail check while that request is still open.
The [usage button](usage/usage-toggle.component.ts) opens the selected
plan or budget. The [recovery options](usage/usage-recovery.component.ts) show
which plan changes the member can make.

### Replies and Stop

Personal sessions can receive a private reply in page memory, outside saved messages.
It appears as safe Markdown. Its matching clearance, Stop, a replaced connection
or leaving the session removes it. Signing out in another tab also removes it.
Returning tabs check their session again. Reconnecting cannot recover the reply.
Clearing a reply removes its diagrams and cancels drawing still in progress.
Keyboard focus moves to the conversation if a removed reply control had focus.

[Message formatting](../markdown/README.md) handles links,
code and diagrams for assistant replies and messages between colleagues.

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

[Direct and group chats](../direct/README.md) use the same
message box and read marker as the assistant workspace. The colleague chat screen
tracks pending changes and keeps the current conversation visible after reconnecting.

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

Members come here for personal and shared assistant sessions, and use the results to
continue the task, approve a tool action or return to it later.

[The connection service](../../../../../state/connection/README.md) carries live updates from [the server](../../../../../../server/README.md).
The [workspace file store](../../../../../state/files/workspace/workspace-files.store.ts) checks which
attachments can be offered. The workspace opens the Files tab, handles focus and
replaces broken thumbnails. The [file preview](../../files/preview/README.md) displays files the member may open.
The [personal connection notice](../../tools/personal/README.md) links to My tools.
The workspace embeds [Memory](../../memory/README.md) and [Live view](../../computers/live-view/README.md),
and uses [shared controls](../../../elements/README.md).
Uploads are unavailable in private shared-assistant sessions. Keyboard shortcuts, phone
menus, focus restoration and reduced motion are supported.
[Detailed behaviour and checks](../../../../../README.robot.md#chat-workspace) include retry
rules and the distinction between browser checks and a fresh-install check.

Browse [all website pages and shared controls](../../../README.md).

### Business logic

- Each model shows its payment source. At a plan limit, a member can use an available reset
  in ChatGPT or switch to the organisation model if allowed.
- With a simulated provider, the chat checks a test reply once before the member can choose
  a confirmed plan. A failed test leaves the plan unconfirmed, and a recovered draft stays
  locked until they choose how to pay.
- If a send result is unknown, the draft is kept and the sender can check again. Lost access
  clears messages, drafts and files.
- Participants can see a tool review, but only the requester can allow or block it.
- A closed chat keeps its history and files as read-only, while an archived colleague chat
  can still receive messages.

<details>
<summary>Technical details</summary>

Talk to a personal or shared assistant and find earlier conversations.
Choose a starter to fill the message box or write a new message. The draft waits
until you press Send. During a reply, open Activity to see what the assistant
is doing. [Direct chat](../direct/README.md) handles messages between colleagues. People can also review requested tool actions, open files, read memory and watch the assistant's [computer](../../../../../../../GLOSSARY.md#computer).

</details>

## How to run or test it

The workspace tests cover [files and screenshots](workspace.component.spec.ts),
[activity and stopping a turn](panel/workspace-activity.spec.ts),
[session recovery and sending](session/workspace-session.spec.ts) and
[history and reconnection](session/workspace-history.spec.ts). They share a
[test browser](../../../../../test/support/conversations/workspace/workspace-capture.ts). Each suite
restores its own dialogs, timers and network mocks after every case.

[Private reply tests](../../../../../state/conversations/personal/private-reply.spec.ts) check that Stop clears the text before the
server confirms the request. A delayed copy of the same reply must stay hidden.

Run the workspace checks from the repository root. The
[draft tests](session/session-drafts.spec.ts) exercise the selected session and its
attachments through the real page.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/**/*.spec.ts' \
  --include='../state/conversations/personal/private-reply.spec.ts' \
  --include='../state/conversations/personal/session-configuration.spec.ts'
```
