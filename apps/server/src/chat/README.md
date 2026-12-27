# Chat

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server entry points and requests](../README.md) › Chat

**Working together in a conversation**

Write a message → **Check access and deliver it** → Read the reply

People use chats to talk to each other or ask an assistant for help. This part saves their
messages, sends assistant work to the right computer and returns replies to those allowed to
read them.

## What it is responsible for

- Creates direct, group and assistant conversations, and manages participants.
- Asks [Conversations](../../../../libs/conversations/main/src/sessions/session-creation.ts)
  to check the assistant and paying group on each creation request and retry.
- Returns visible history, [conversation lists](lists/README.md) and each person's archive and read choices.
- Tells each authorised reader whether they may close a conversation.
- Includes the assistant service's ready or waiting state in authorised chat history and live updates.
- Starts assistant turns, delivers files and work, and checks reports before saving replies.
- Handles a person stopping a reply and manages tool approvals.
- Sends [spending stops](../../../../libs/budgets/stops/src/pending-budget-stops.ts)
  for unfinished turns before sending more work to the computer.
- Checks [waiting calls](approvals/bridge-approvals.ts) independently. A slow approval cannot hold up
  the others. A saved stop reaches the computer before the decision.
- Uses [Tools](../../../../libs/tools/approvals/README.md) and a
  [live reply](approvals/bridge-retained-call.ts) from the original computer to check whether a
  call can be retried.
- Shows saved Ask call status only to its requester. It checks saved non-dispatch
  proof against a private signal from the original computer before showing whether
  that call is still waiting.
- Lets the original requester authorise one replacement while that call is still waiting.
  The computer keeps the request bytes; the server passes only the saved decision.
- Keeps private sessions separate when people share an assistant's computer.
- Prepares side conversations and lets members review text before sharing it back to the parent chat.
- Refuses new work in closed chats and repairs unfinished work without disrupting other chats.
- Lets current direct participants, group creators and session requesters close their chats.

Internal routine delivery waits for one matching saved start and its acknowledgement.
A timeout, refusal or lost connection ends that wait and prevents a delayed acknowledgement
from releasing credentials. The sender records Stop intent for unconfirmed delivery.
This confirms delivery, not completion of the routine. Automatic execution stays disabled.

Public chat routes and subscriptions reserve routine session identifiers for internal
preparation. People cannot create, change or read those sessions through these routes.
History and list titles also check how the session was created before opening private
text, even when a history page starts after the creation record.

The older isolated-thread Memory helpers check the saved turn, requester, matching grant
and registered caller before selecting the reviewed Recall, Remember, Correct and Forget
definitions.
Only the requester's personal scope is accepted. Passing privacy evidence must match
the server source, computer image and host. The builder repeats these checks after
waiting for tool definitions and permissions. A separate internal remember builder
uses the same privacy evidence, saved-turn, caller and policy checks without reading
or saving facts.
Memory writes need their own checked permissions and current turn. The isolated-thread
helpers keep their deployment checks. Personal chats use the ordinary assistant thread
and check the private Memory keys before starting.
The internal personal memory adapter checks saved membership before the catalogue or
permissions. It checks each permission once, then confirms that the access records
have not changed while waiting. A saved removal keeps its refusal even when another
service fails. Ordinary chat messages and uploads do not invalidate the list.

**Messages and access.** Two members can exchange private messages without starting assistant work. Members can start group chats with reviewed people. Offered groups are limited to those they belong to. Creators can add or remove participants; others can leave. They can still remove or leave after a group closes, while adding someone is refused. Changes reject stale choices, and saved retries cannot add someone again. New chats can report that permissions are still applying so the website keeps the draft. A saved removal stops reads and live connections before the permissions service catches up. Later joiners see only messages from their latest join onwards. Lists reuse permission facts within a request and check for changes after each answer from the permissions service.

History loads before the final current-access check and before private text is opened. A removal during loading refuses the reply. Reads check access at that moment; they do not use the short write check. Commands load history first, then watch only the small records deciding access. A busy conversation cannot itself refuse a reader. Saved close checks remember the last position and read only new changes.

**Lists and personal choices.** The conversation list uses visible activity, visible titles for search and continuations naming only visible chats. Reaching its fixed scan limit returns an incomplete result rather than extra pages that could reveal hidden chats. Late joiners see their join time, including in personal sessions. Group lists show current participants without earlier creation details. The website loads the first page; paging controls remain planned. Archiving and read markers affect only that person and appear on other devices after the read tables catch up. Leaving and rejoining starts fresh choices. A lost reply can be checked by its original request id; checking starts no assistant work or spending.

It also shows one completed welcome under its own kind. Its archive choice moves
that row between recent and archived without changing a conversation.

**Assistant replies.** A turn is one message and the assistant's reply. The [bridge](../../../../GLOSSARY.md#bridge), the computer's connection to the server, receives work and returns progress. Waiting work is retried through short service outages until accepted, including after reconnecting. Finished chats are left alone while another reply is pending. Computer history is reused while unchanged and checked again before sending work or files, so new control intent holds waiting delivery. Each file is sent once per connection; its receipt, meaning confirmation of arrival, must come before that chat's turn. Waiting files leave spending stops and approval checks available. A slow chat read delays that chat rather than every chat. Shutdown waits for unfinished checks.

For personal Memory chats and turns without Memory, the server combines adjacent pieces of the same reply before saving them. It checks each piece against saved text before confirming it to the computer. Repeats are recognised without another save, including after reconnection. Accepted reports keep saving after the connection drops. Chat and computer summaries read new changes after their first load and save only if the stored position still matches the history checked. Each summary has a memory budget: a large one is dropped on its own, leaving others available. Saved failure reasons distinguish a person's stop request from a computer restart, model error or tool refusal. Message and stop requests refuse ids already used by another saved record, including a report.

For shared and routine turns, saved Memory evidence prevents reply text, reasoning and
command hashes from becoming saved chat content, even after the turn ends. The bridge discards reply and
reasoning text, saves an unavailable status and confirms it to the computer. Repeating
a report returns the same confirmation; reconnecting restores only that status.
Command hashes and text hidden on status reports remain refused. Rebuilt private
context excludes every assistant reply from that turn, including replies saved before
recall. Human messages remain saved. Completed private replies can reach an already
connected reader once, through bounded server memory.
[Conversations](../../../../libs/conversations/main/src/turns/history/private-reply.ts)
checks the saved turn and computer before Server releases the text. The server records the last
access and memory events it checked. Before sending, it refuses later changes.
Ordinary messages do not delay delivery. Browser support is still planned.

**Live updates.** Open chat pages keep checking access when installation or group membership changes. Removing someone from a group closes their private session with its assistant within two seconds. If another permission update takes too long, the page reconnects after five seconds and resumes from saved messages. The server checks each open chat's feed position every 100 ms and loads content only when it changes. Computer status comes from a small read-table record updated by background workers. A sleeping or waking computer shows Starting; recovery lasts until a new ready record appears.

**Private and shared work.** Turn building uses shared session settings from the
events library for mode, context, tools, files and paying groups.
 Each assistant has one [computer](../../../../GLOSSARY.md#computer); a group shares its assistant's computer. Each member gets a separate private session and a [private turn](../../../../GLOSSARY.md#private-turn) by default. That turn gets earlier completed replies from the same member and starts a fresh [Codex](../../../../GLOSSARY.md#codex), the AI agent. Personal memory starts require the deployment’s own passing checks. An admitted personal turn can use four reviewed memory tools. Browser display of private replies remains unavailable. A [memory-free turn](../../../../GLOSSARY.md#memory-free-turn) can use the shared disk and browser but receives no earlier private context. Losing spending access does not remove the right to read or stop existing work.

Personal memory-free turns can receive a short list of reviewed, free tools available to both the person and assistant. Ask tools also need reviewed approval details. A server needing a personal key also needs the person’s consent for that assistant.
Chat explains a consent refusal with a My tools link and no account details.
The gateway checks rights again for each call. The computer and gateway keep the reviewed Allow mode, so changing a tool to Ask refuses an old automatic call. The server checks whether a computer supports approval messages first; older computers get Allow tools only. Private turns with a group assistant stay restricted and receive no tools. [Memory](../memory/README.md) explains fact references and the extra checks before renewing a pass. Invalid older memory records do not prevent ordinary messages or stop requests.

**A person stops a reply.** The server gives a stop request priority over progress waiting to be saved. It uses the same saved chat summary as reports, rather than reloading every piece of a long reply. A separate check sends saved stop requests without waiting for normal turn or file delivery. A stop request records intent; the computer's later result says how the turn ended.

**Spending limits.** Reported charges can take a running reply past a limit. Only the next paid request is refused. An explicit administrative stop still applies immediately. Personal turns use the latest default paying group when queued; a paying group is the group charged for the work. A small shared summary reads each new spending change and provider switch-on change once. A queued turn keeps its saved payer and position. An applicable spending stop refuses it even after the limit rises or the default payer changes. Checks run again after saving the computer's start and before issuing a pass. Repeating a start checks current membership, while pass renewal and turn closure keep the original model and provider. A stopped turn cannot renew its pass.

The server saves a budget refusal before telling the computer that work cannot start. Reconnection recovers the spending notice even if the computer restarted before the notice was saved. Access is checked before returning a refusal, so a removed member cannot learn the payer's spending state. Saved spending stops go before files, turns and approval replies. The server checks after waiting for a connection or preparing work, then immediately before sending a turn. Unfinished stops repeat after a lost send or reconnect. A pending check holds only that chat; file receipts do not restart the check. Other turns on the computer can continue, and raising a limit cannot revive stopped work. These checks do not change chat reading or desktop viewing rights.

A slow approval read can also allow the same spending stop to be sent again.
The computer keeps that turn stopped and leaves other turns alone. The waiting
approval still receives one settlement reply, after the first stop.

Authorised readers receive live notices for spending stops on requests they can see. The notice contains no amounts. Saved status survives reconnect and shows the reason and work state. Only the requester sees limits and call amounts, distinguishing money held, charged or released and calls that might have been sent. Reads start no work and still check access after a failed load. If a live update takes more than ten seconds to load, the connection closes so the website can reconnect and read saved status.

**Approvals and tool reports.** Tool starts and finishes are saved and appear in the feed. Approval cards name their turn so the website can hide choices after work stops. Replies preserve saved dates and cancellation reasons. A saved takeover cancels unused approvals for the same computer generation and turn. The bridge sends its local work gate before an approval reply, including after reconnect. An approval belonging to another person or installation gets the same refusal as a missing one. Changed tool rules or a failed tool-list check end a pending approval, even if a later check succeeds first. Approval reads run separately so one slow chat does not block others. Failed reads are spaced out, and the computer is told when another wait cannot be accepted. Missing details can be fetched; requester retries require proof that the call was not sent.
The original call status read shows saved attempts to current participants. It says
unknown unless the original turn, saved non-dispatch proof and live bridge signal
all agree. Removed and foreign callers receive the same refusal for a saved or
missing call, even when reading saved history fails. Reading it sends no work.

**Side conversations.** A child chat is a side conversation started from another chat. A member can review their own group message, select people and an assistant, then save the request. [Child routes](children/child-routes.ts) check the group and take its payer from the team assistant’s [creation record](../../../../libs/events/agents/main/src/assistant.ts). Separate commands create the child and wait for permissions before copying only the reviewed source message as readable prose in the child. Repeats return the same saved records. Server schedules recovery after a restart. Conversations checks the saved request and current access before creating the chat, saving its first input or activating it. It records confirmed refusals and leaves requests queued during an outage. Only the requester can read status. The requester can retry a proven refusal with the original choices. An activated child can start its saved first input after the computer prepares a separate restricted thread. The models process checks the original request, access and remaining allowance before the computer receives a pass. The public child request still reports its saved stage; later messages do not start here.

The context builder for an existing usable shared child includes completed exchanges from that child, including replies to other people. It excludes parent history, private sessions, files and unfinished text; the first turn uses only the saved reviewed source. Child output must match the computer, assistant, conversation, turn, requester and thread admitted by the server. A thread is the agent's separate working session for that chat. Later replies are checked against the access mode saved when work began. Only the start report states that mode. The creator can invite someone only after acknowledging that shared history becomes visible, remove others, or let others leave. Inviting someone grants access only to the child. People can recover their own saved leave result without reopening it. A link to the parent appears only while the reader may still read the source message; otherwise it returns no parent details.

Members can review a completed child answer, a saved reply from a running turn or their own interim update before sharing text to the parent. The entry credits the publisher. Files are unavailable. Failure or lost output before saving the parent entry invalidates the review; unrelated child messages do not. Sharing text here is separate from publishing tool-server settings in [integrations](../integrations/README.md).

**Closed chats.** An authorised person can close a chat for everyone in it. An Owner or Admin can also close a group chat after its creator is removed from the installation. This grants no access to its messages or files. The first saved close wins, and a lost reply can be checked using the same request id. Saved closure refuses new passes and rebuilt context. Displayed assistant output stays as it was at closure: later reports, decisions, tool sends, child publications and agent or system posts remain saved but hidden. Human posts remain visible, and the list keeps showing Closed. Waiting inputs receive saved failures; admitted work receives a stop request while its original computer is ready. Cleanup checks large chats over several passes, repairs missing computer-turn endings and finishes when all work has settled. It survives restarts and older close records without waking a suspended computer or resending input. A delayed shared start after cleanup is refused, but its matching failure report can finish saving. Output still needs an admitted start. Acknowledging delayed reports keeps other chats on the same connection working.

The server renews computer passes through authenticated Kubernetes management access as root. It sends the signing public key so the computer can verify the pass and save its identity. Desktop and Codex processes cannot replace passes through HTTP. [Computers](../computers/README.md) explains control intent, which blocks new work without granting control.

Saved routine Stop cancels the exact turn's waiting start acknowledgement. A restarted
bridge recovers accepted starts once when it connects, only to stop them. It never
repeats their input or rereads the computer history for each finished chat.
Chat and routine wake requests use [Computers](../../../../libs/computers/README.md).
Routine preparation can wake the recorded sleeping computer through this same bridge.
It waits for the same computer generation to become ready and checks again after
connecting. Other turns on the shared computer keep running.
If a wake ends while the bridge reads saved reports, it stops before saving a late
spending refusal.
The models process releases the routine only after checked native closure and budget Stop.
If the native turn completes before Stop reaches it, the routine still finishes as interrupted.

## Main files

| File | What it does |
| --- | --- |
| [Turn delivery](turns/README.md) | Deliver pending turns, files and stop requests to a connected Computer. |
| [Turn credentials](credentials/README.md) | Sign a Computer’s access only after checking the turn and its member again. |
| [Computer connections](bridge/README.md) | Open the socket, recover missed reports and confirm transfers of control. |
| [Computer reports](reports/README.md) | Check each report and its saved receipt before acknowledging delivery. |
| [Budget stops](budgets/README.md) | Explain why a spending limit stopped work and pass the stop to the computer. |
| [Public commands](commands/README.md) | Check ids and personal chat readiness, publish replies or stop work after closure. |
| [Side conversations](children/README.md) | Check a group member’s request and finish a saved start after interruption. |
| [History and live updates](live/README.md) | Read visible messages and keep the current chat up to date. |
| [Tool approvals](approvals/README.md) | Check the saved request and relay the member's decision to the computer. |
| [Routine hand-off](routines/README.md) | Recover a waiting computer and link the saved start to its original connection. |
| [routes.ts](routes.ts), [commands.ts](../../../../libs/conversations/main/src/turns/messages/commands.ts), [groups.ts](../../../../libs/conversations/main/src/participation/groups.ts), [reads.ts](../../../../libs/conversations/main/src/turns/history/reads.ts) | Handle conversation creation, messages, group choices and saved results. Account uses the same saved facts for the member's projected groups. |
| [options.ts](options.ts), [access.ts](../../../../libs/conversations/main/src/participation/access.ts), [participation.ts](../../../../libs/conversations/main/src/participation/participation.ts), [participants.ts](../../../../libs/conversations/main/src/participation/participants.ts), [private-session.ts](../../../../libs/conversations/main/src/sessions/private-session.ts) | Check current access, latest joins and participant changes. |
| [History route](live/history.ts), [visible rows](../../../../libs/conversations/main/src/turns/history/rows.ts), [public-history.ts](../../../../libs/conversations/main/src/turns/history/public-history.ts), [display.ts](../../../../libs/conversations/main/src/turns/messages/display.ts), [public-id.ts](../../../../libs/conversations/main/src/sessions/public-id.ts), [realtime.ts](live/realtime.ts), [list-summary.ts](../../../../libs/conversations/main/src/turns/history/list-summary.ts), [page tokens](../../../../libs/projections/pagination/README.md), [preferences](../../../../libs/conversations/preferences/README.md) | Return visible messages, live updates, lists and personal choices. |
| [turn-credentials.types.ts](credentials/turn-credentials.types.ts) | Describe the pass and reply to the computer. |
| [bridge.ts](bridge.ts), [bridge-poll.ts](turns/bridge-poll.ts), [bridge-conversation.ts](turns/bridge-conversation.ts), [turn input](../../../../libs/conversations/main/src/turns/messages/bridge-input.ts), [start.ts](bridge/start.ts) | Connect computers and deliver pending work with the message's files. |
| [reports.ts](reports/reports.ts), [connection details](reports/reports.types.ts), [chat-summary.ts](../../../../libs/conversations/main/src/turns/history/chat-summary.ts), [turns.ts](../../../../libs/computers/lifecycle/src/turns.ts), [admission.ts](../../../../libs/conversations/main/src/turns/admission.ts), [turn-threads.ts](../../../../libs/conversations/main/src/turns/turn-threads.ts), [write-priority.ts](../../../../libs/conversations/turns/src/write-priority.ts) | Check and save reports and turns, with priority for stop requests. Keep the payer selected for a private message in offline tests. |
| [tool offers](../../../../libs/tools/offers/src/README.md), [turn-credentials.ts](credentials/turn-credentials.ts), [private-context.ts](../../../../libs/conversations/context/src/private-context.ts), [shared-context.ts](../../../../libs/conversations/context/src/shared-context.ts), [memory-admission.ts](../../../../libs/conversations/main/src/sessions/memory-admission.ts) | Prepare tools, passes, permitted earlier messages. |
| [approvals.ts](approvals/approvals.ts), [bridge-approvals.ts](approvals/bridge-approvals.ts), [budget-stops.ts](budgets/budget-stops.ts), [budget-refusal.ts](../../../../libs/conversations/main/src/turns/budget-refusal.ts), [bridge-budget-stops.ts](budgets/bridge-budget-stops.ts) | List [requests](../../../../libs/tools/approvals/src/requests.ts) and check [waiting calls](../../../../libs/tools/approvals/src/waiting.ts) with Tools. Deliver spending notices and stops. |
| [child-routes.ts](children/child-routes.ts), [child-requests.ts](../../../../libs/conversations/main/src/turns/children/child-requests.ts), [child-root.ts](../../../../libs/conversations/main/src/turns/children/child-root.ts), [child-recovery.ts](children/child-recovery.ts), [recover-child-requests.ts](../../../../libs/conversations/main/src/turns/children/recover-child-requests.ts), [child-failure.ts](../../../../libs/conversations/main/src/turns/children/child-failure.ts), [child-hold.ts](../../../../libs/conversations/main/src/turns/children/child-hold.ts), [child-access.ts](../../../../libs/conversations/main/src/turns/child-access.ts), [origin.ts](../../../../libs/conversations/main/src/turns/children/origin.ts), [Publication routes](commands/publications.ts) and [reviewed answers](../../../../libs/conversations/main/src/turns/children/publications.ts) | Prepare side conversations, recover their requests and share reviewed text. |
| [close.ts](../../../../libs/conversations/main/src/participation/close.ts), [group-close-access.ts](../../../../libs/conversations/main/src/turns/group-close-access.ts), [close-cleanup.ts](commands/close-cleanup.ts), [closure history](../../../../libs/conversations/main/src/turns/history/closure-history.ts), [bridge-control.ts](bridge/bridge-control.ts), [Pause records](../../../../libs/computers/control/pausing/src/bridge-pausing.ts), [bridge-resume.ts](bridge/bridge-resume.ts) | Save closure, end work in closed chats and coordinate computer pausing and report recovery. |

## How it connects

The website calls these handlers to open chats, send messages and receive live updates.

```mermaid
flowchart LR
  reader[Signed-in member] -->|sends messages with files, closes groups and reads| chat[Chat]
  chat -.->|members, turn input and closure checks| conversations[libs/conversations]
  chat -.->|shared session settings| events[libs/events]
  chat -->|checks welcome completion and saves events| store[Event store]
  chat -->|records turn endings and ends closed work| computer[Assistant computer]
  chat -->|wakes a checked Ask replacement| computer
  chat -->|checks access, personal key consent and spending| models[Models process]
  chat -->|checks remembered facts| memory[Memory]
  chat -->|selects and checks input| memory
  chat -->|four memory definitions and one-use private input| computer[Assistant computer]
  chat -->|asks to start an activated child| models
  models -->|checks the saved root and turn| chat
  computer -->|reports routine start, retained call status and pass renewal| chat
  chat -->|checks lease, deadline and cancellation before routine credentials| computer
  computer -->|personal replies and checked files| chat
  chat -->|private reply, clearance, call status and service readiness| reader[Authenticated reader]
  chat -->|checks access, spending and loaded references| models[Models process]
  collector["private-memory-qualification<br/>checks deployment results"]
  chat -->|checks deployment results| collector
```

### Business logic

- Unfinished welcomes and unconfirmed personal model choices stop a message before assistant
  work starts.
- Forgetting a fact stops future Memory reads, while saved replies quoting it remain.
- Linked ChatGPT accounts use a simulated provider, and automatic routine execution stays
  disabled.

<details>
<summary>Technical details</summary>

Personal chats with Memory on offer the reviewed Recall, Remember, Correct and Forget
tools on the member’s own assistant thread. Recall finds saved facts and records which
ones the assistant loaded before returning their text. Remember saves a personal fact;
Correct replaces one and Forget hides one. Every call checks the signed pass, current
grants, the member’s own assistant and any facts already loaded by the turn.
Other reviewed tools can share the same bounded list.

[Conversations](../../../../libs/conversations/main/src/turns/history/initial-reply.ts)
checks the size of the initial message and the reply that gives the computer its pass.
The [chat contracts](README.robot.md) explain initial personal loading and pass renewal.
Renewal checks access and loaded facts again without resending initial input. Correct,
Forget, removal and Stop can refuse renewal. The older isolated-thread Recall helper
checks its [discovery receipt](../../../../libs/events/main/src/recall-receipt.ts)
and deployment settings. Ordinary personal threads do not use that exchange.

This folder handles conversations between people and with assistants. It saves messages, sends assistant work to the right computer and returns replies and live updates while checking who may read each chat.
[Server](commands/personal-chat-setup.ts) checks that the member has finished their welcome.
[Conversations](../../../../libs/conversations/main/src/sessions/personal-chat.ts)
checks which models they may use and who can pay. An unfinished member gets
a plain refusal before any assistant work starts.
With a simulated provider a member can test a
[linked ChatGPT account](../../../../libs/models/main/src/admission/chatgpt/plan-client.ts) in private chat,
even at the organisation limit. After a successful test, they can choose the plan
alongside the organisation's managed model. Each offer names both models and can
include the member's current plan limits. The organisation pays for ordinary sends.
If Models cannot confirm a personal choice, the server leaves the message unsent.
If the personal model becomes unavailable or the member signs in again before
sending, the browser checks chat access before offering a new choice for the draft.
Members can check why a saved trial or follow-up failed, including a lost reply.
One message can name its author's scanned attachments. The command checks each file
before saving the message. Keep the virus list warning visible on the saved file.
Older messages still open without file references.

[Turn privacy](../../../../libs/memory/turn-privacy/src/report-memory.ts) checks which
reports Server can save. Personal chats with Memory on save replies, command results and checked files.
They can read clean files attached to the current message. Replies and files remain
readable after a reload. Their completed turns let the computer sleep again.
Forget removes the saved fact from Memory so
future Memory reads cannot use it. Saved chat replies and command results stay,
including any text that quoted the fact. Files the assistant already made stay too.

For shared and routine work, after sending a completed private reply,
the server keeps only its identity. It can ask
the original browser to clear it when loaded memory changes or its computer connection
closes. Another tab or session receives no copy. Browser display and removal are not
connected yet.

[Protocol](../../../../libs/protocol/conversations/list/README.md) checks list filters.
[Pagination](../../../../libs/projections/pagination/README.md)
ties each subsequent page to the same member, filters and list revision.

[Request checks](../../../../libs/conversations/commands/README.md) separate a
plan choice from the submitted message. [Routes](routes.ts) supply the member
and perform the final access check. A saved change returns its receipt. If
the write fails, the reply includes only the [status](../../../../libs/event-store/receipts/README.md).

[Conversations](../../../../libs/conversations/README.md) saves messages, checks access and chooses earlier exchanges for each turn.
The [server](../../README.md) registers chat requests and live connections for the [website](../../../web/README.md). [Members](../members/README.md) checks membership; [assistants](../assistants/README.md) defines shared assistants. [Files](../files/README.md), [computers](../computers/README.md), [memory](../memory/README.md) and [providers](../providers/README.md) supply attachments, desktop access, remembered facts and model choices. [The assistant computer](../../../computer/README.md) runs the work. [Shared models code](../../../../libs/models/README.md) decides spending and tool access; [background workers](../../../ops/README.md) keep read tables and permissions current.



Browse [all server entry points and request handlers](../README.md).

</details>

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/conversations/messages/chat-http.test.ts
```
