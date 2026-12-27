# Conversation contracts

For people, read [README.md](README.md) first.

This guide covers the whole Conversations family, where main owns assistant checks before chat creation, welcome chat listing, colleague lookup and saved message or close checks, and linked peers own [membership and thread checks](../admission/authority/README.md), [turn admission](../admission/main/README.md), [budget refusals](../admission/refusals/README.md), [turn preparation](../bridge/README.md), side conversation [requests](../children/requests/README.md), [recovery](../children/recovery/README.md) and [publication](../children/publication/README.md), [closure](../closure/README.md), [groups](../groups/README.md), [visible history](../history/public/README.md), [private replies](../history/replies/README.md), [history summaries](../history/summary/README.md), [participation](../participation/README.md), chat [access](../sessions/access/README.md), [context](../sessions/context/README.md) and [setup](../sessions/personal/README.md), [tool delivery](../tools/README.md) and [saved commands](../writes/README.md).

## Private replies

For types only, use `@opencrane/conversations-history-replies/initial/types` for an admitted
turn, `@opencrane/conversations-history-public/types` for history options and
`@opencrane/conversations-sessions-personal/types` for setup and model settings.

Import `computerFrameSchema` from `@opencrane/conversations-frames`
and `ComputerFrame` from `@opencrane/conversations-frames/types`.
Use [`computerFrameSchema`](../frames/src/computer-frame.ts) on a decoded Computer
message. It checks only the string `type` and returns the original object.
Keep every field so the next validator can reject extra data. A type alone
never authorises a write or a delivery. [The tests](../frames/test/computer-frame.test.ts)
cover malformed headers, new message types and unexpected fields.

Import `ReplyIdentity` from `@opencrane/conversations-history-replies/private/types`.
Use `savedBinding` from `@opencrane/conversations-history-replies/private` before
delivering a private reply. Read the original start, verify the computer
generation and require one recorded `agent.output_lost` for this turn.
The start must be later than the position at which this connection opened.
The requester, assistant, thread and input generation must agree with the
first saved Memory record.

Server calls `requireAdmission` again before release. It still owns the live
reader check, scope history, deadline for checking access, reply bytes and
WebSocket. Run the [private output tests](../../../apps/server/test/conversations/realtime/private-output.test.ts)
with the [Server test services](../../../apps/server/README.md#how-to-run-or-test-it).

## Turn admission

Use `@opencrane/conversations-admission-authority` for the member check and
turn refusal types. `@opencrane/conversations-children-recovery/hold` keeps a
child waiting until its request is active. `@opencrane/conversations-admission-refusals`
checks a saved budget refusal before trying to record it again.

Use `binding` from `@opencrane/conversations-admission/schema` to validate
the saved request. Check its [provider choice](../../events/models/providers/src/turn-binding.ts)
against the turn. `@opencrane/conversations-admission` supplies `requiredExecutionMode`,
`requestedTurn`, `decideTurn`, `startAuthority` and `isFinalAdmissionRefusal`.
Import the checked input, history options, execution mode and authority types
from `@opencrane/conversations-admission/types`.
The caller supplies the chat and computer summaries. It owns the command and
the conditional append to the computer stream.

1. Match the request to the assistant and saved message. Keep a saved refusal,
   payer, thread or start on replay. Refuse new work during computer control.
2. Before the short access check, read the provider, budget and membership
   history. Check the group that pays and the group that owns the assistant.
   The access check watches the member, assistant and relevant team streams.
3. Use the returned checks around the append. On a repeated start check
   membership before disclosing a [spending stop](../../budgets/stops/README.robot.md).
   Recheck access before and after checking the allowance again under the
   original deadline. On a new start confirm the
   provider settings before writing and confirm access again before disclosing
   the result.

`requiredExecutionMode` checks the private key directory via Isolation for
personal work. Missing or insecure keys leave Memory off. Verify access,
replay and charging with [turn costs](../../../apps/server/test/conversations/turns/admission/turn-admission-cost.test.ts),
[personal payers](../../../apps/server/test/conversations/turns/admission/personal-payer.test.ts) and
[computer turns](../../../apps/server/test/computers/computer-turns.test.ts).

## Assistant sessions

[`agentSessionData`](../turns/src/agent-session.ts) checks the saved chat before a turn,
credential request or report. It raises `ReportRejected` for a conversation
between people. Server handles the transport and publishes files only when
processing a report. Checking the session type loads no upload route.

## Conversation access

[Member session checks](../participation/src/member-session.ts) run after Server reads
the cookie. `memberCandidate` checks the configured organisation, silo and write
origin before resolving the member ID. A candidate alone grants no chat access.
`requireMemberSession` also calls `chatAccess` with the requested conversation,
read or post permission and the caller’s choice about pending updates. Both use
`MemberRefusal` from `@opencrane/people/member-refusal`. A missing session returns 401, a denial 403, an
update still in progress 425 and an unavailable check 503.

Run `nice -n 10 npx vitest run apps/server/test/people/members/member-guard-http.test.ts`
for the HTTP checks. The [organisation audit](../../../apps/server/test/identity/sessions/organisation-check.test.ts)
also follows the calls through both packages.

`MemberOptions` in `@opencrane/conversations-participation/member-session` adds the member
lookup from People to `ParticipationOptions`. Server supplies the feed.
`MemberChecks` says whether a request writes, names an optional conversation
and states whether the caller can handle a permission update in progress.

Import `ParticipationOptions` directly from `@opencrane/people/group-options`.
Some callers name these [settings](../../people/main/src/membership/groups/options.ts)
`ChatOptions` locally.
Supply the silo ID, event store, database query and permission binding.
Server adds its provider settings and member feed only for routes that need them.
Desktop control and participation checks use the smaller contract.

Use `@opencrane/conversations-participation/access` for read, subscription and write checks.
Read earlier messages before starting the two-second write window. Watch only
the streams that grant access, including the owning team for a shared assistant.
Ordinary chat activity cannot invalidate a private subscription. Keep the original
join position and check it again after a membership change.

## Choosing a group

Use [`@opencrane/conversations-groups`](../groups/src/groups.ts) for group
lists, reviewed membership and the saved snapshot sent with a new chat.
After checking the member, Server parses the request with `groupListQuery`
before calling `chatGroups`. Accept only a trimmed search up to 100 characters,
an optional `after` ID and a page size from 1 to 50. The default page size is 20.

[Group checks](../groups/src/groups.ts) use the latest saved join in each
team. Account returns no list while its projection is behind. Chat requires
applied permissions and refuses a snapshot above 97 active members. Before
creating a chat, check both the reviewed position and the participant IDs.
Both this check and the final [Server check](../../../apps/server/src/chat/routes.ts)
use `groupChangedMessage` for a stale review.
Desktop control checks the saved join within the caller's deadline.

Run the Account and group tests from the repository root with NATS and PostgreSQL.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/identity/account/account-http.test.ts \
  apps/server/test/conversations/direct/groups.test.ts
```

## Posting a chat command

Import `chatCommandFields` and `readChatCommand` from
[`@opencrane/conversations-commands`](../commands/README.robot.md).
Import `chatCommand` from
[`@opencrane/conversations-writes`](../writes/src/commands.ts).
Server checks the request body with `chatCommandFields.parse`. Each value must be
[a JSON value](../../protocol/json/README.robot.md) if present. Pass the result to
`readChatCommand` with the member id and the conversation id from the route.
Only a message can use the member's plan. Keep the offer id separate from the
command. The [plan validator](../../protocol/models/chatgpt/src/plan.ts) checks its format.

`chatCommand` also checks submissions from workers. Only the validated conversation
mode or execution mode can reach the write and retry checks.
The original and retried commands return the saved sequence on confirmation.
[Event Store receipts](../../event-store/receipts/README.robot.md) distinguish a
save from a conflict, rejection or unavailable result.

## Sessions and history

Import the history function for the session from
[`@opencrane/conversations-context/private`](../context/src/private-context.ts)
or [`@opencrane/conversations-context/shared`](../context/src/shared-context.ts).
Live connections check the current session with
[`@opencrane/conversations-sessions-access/authentication`](../sessions/access/src/session-auth.ts).

Use [`@opencrane/conversations-sessions-access/public-id`](../sessions/access/src/public-id.ts) to keep
ids beginning with `routine-session-` out of public chat requests. List and
message readers use separate checks before showing a member's history.

Server reads `personalContext` from `@opencrane/conversations-sessions-context` for
[HTTP](../../../apps/server/src/chat/routes.ts) and
[live updates](../../../apps/server/src/chat/live/context-live.ts). Look up the
personal computer and member in the same silo. If a computer exists, check
`actsFor` before returning its assistant ID. A refusal clears the ID. This
read performs no append and starts no turn.

The [personal setup route](../../../apps/server/src/chat/commands/personal-chat-setup.ts)
uses [`@opencrane/conversations-sessions-personal`](../sessions/personal/src/personal-chat.ts).
Server checks restore mode and assignment. It asks for the selected chat
model before checking the completed welcome. Only then does it check the
member's and assistant's grants. Check both grants together. An unavailable
permission service takes precedence over a refusal.

A spending stop blocks both choices. An organisation limit can still allow
the member's own plan. An untested account gives a trial choice only.
[The message route](../../../apps/server/src/chat/routes.ts) uses
[`@opencrane/conversations-sessions-personal/access`](../sessions/personal/src/plan-access.ts) to
check the selected model and grants again before confirming the offer.
Server retains the verification service, final message check and logging.
See [setup order](../../../apps/server/test/models/plans/personal-chat-setup.test.ts) and
[plan selection](../../../apps/server/test/models/plans/personal-plan-turn.test.ts).

The chat response includes the disabled
[Memory status](../sessions/context/src/memory-admission.ts). It does not load facts.
[Assignment tests](../../../apps/server/test/conversations/access/chat-context-live.test.ts) cover
permission changes and silo boundaries. The
[status test](../../../apps/server/test/memory/startup/memory-admission.test.ts) checks
the message against both private Memory qualification records.

The [bridge](../../../apps/server/src/chat/credentials/turn-credentials.ts) calls
`@opencrane/conversations-history-replies/turn-context` to check the original session and
choose the history for a saved start. It checks for closure before loading
history and again after Recall preparation. Keep history outside the short
access check. A conflict between the saved session and sharing mode raises
`TurnContextUnavailable`. The bridge records the failed turn.

Only [Server](../../../apps/server/src/chat/credentials/turn-credentials.ts) calls
[`@opencrane/conversations-history-replies/initial`](../history/replies/src/initial-reply.ts).
Keep the selected history and remembered facts separate from the new message.
Prepare the reply inside the one-use Memory callback, after signing and
checking access again. Check both the complete turn and the reply after JSON
escaping. A size above 120 KiB raises `LoadedMemoryRefused` before delivery.
Keep the signed pass in process until Server checks Recall and sends the reply.
The helper neither saves nor logs the pass.

Match the first start in the conversation. For a numbered start, renew only
when initial loading was recorded and the saved number is no later than the
new one. A legacy start without a number can renew when the incoming report
has a number. Verify [replays and initial delivery](../../../apps/server/test/memory/delivery/initial/release/credentials.test.ts)
and [account selection](../../../apps/server/test/conversations/turns/admission/turn-credentials.test.ts).

Both context readers keep the newest whole exchanges that fit in 24 KiB of JSON.
Private context reads earlier requests by the same person. A recorded Memory event
excludes all assistant prose for its turn, including replies saved before recall.
Shared context stops at the first saved start for the current message. Lost or
unfinished turns carry the outcome `not_completed`.

Use `@opencrane/conversations-history-summary/types` for `ChatFacts`.
`@opencrane/conversations-history-summary` exposes the summary readers. They retain
event positions for retries and account for Memory evidence within a 32 MiB
allowance. [Memory](../../memory/recorded-facts/README.robot.md) checks each
recorded step through `@opencrane/memory-recorded-facts/memory-context-fold`. If a check fails, keep
chat commands available and refuse further Memory reads from that summary.
Keep the original creation event's session default. Read the author,
execution mode and personal plan reference with the message schema from Events.
Track the most recent human message separately. Omit text and files from the
turn summary. [The message tests](../../../apps/server/test/conversations/summary/chat-message-facts.test.ts)
also cover malformed events that Event Store refuses before replay.

The list query accepts 1 to 50 items and defaults to 20. A signed
cursor bound to a different list raises `ListChanged`.

## Chat lists and personal choices

Server checks each [list query](../../protocol/conversations/list/src/conversation-list-query.ts)
before asking for a page. Use [Pagination](../../projections/pagination/README.robot.md)
to bind a continuation to the original filters. Reject a continuation for a
different viewer, query or list revision.

The [Server routes](../../../apps/server/src/chat/routes.ts) check the member
before requesting a list or command result. Use
[`@opencrane/conversations/reads`](src/turns/history/reads.ts) to check active
colleagues and commands visible since the current join. A missing feed row
can still yield a saved message or close by that member. Match the original
command at its saved position before reporting that the read table is catching up.

[Preferences](../preferences/README.robot.md) handles archive and read choices.
Its write check uses `inheritedChildSubjects` from
`@opencrane/conversations-participation/children` to include any parent and creator
records that grant inherited child access. Main checks the current participation
and any private session on each attempt.

[`@opencrane/conversations/list-welcome`](src/turns/history/list-welcome.ts)
selects the member's own completed welcome. If the read table is behind, check
only the later events through the observed position. A pending completion or
archive change raises `ParticipationApplying` from `@opencrane/conversations-participation`.
Some callers import it as `ChatAccessApplying`. Server rechecks the welcome revision
and chat access before returning the list.

Run [conversation lists](../../../apps/server/test/conversations/direct/lists.test.ts) and the
[welcome list cases](../../../apps/server/test/survey/survey-http.test.ts) with the
Server test services.

## Opening a chat with an assistant

[Server](../../../apps/server/src/chat/routes.ts) calls `assistantCreationDetails`
from [`@opencrane/conversations/session-creation`](src/sessions/session-creation.ts)
before submitting the command. If `actsFor` denies permission, Conversations
raises `ChatRefused` before reading the creation record. Otherwise it reads only
the first event on the assistant stream, allowing ten seconds for the lookup.
If the session requires the assistant’s payer, a mismatch raises `PayingGroupRefused`.

For both new writes and retries, Server adds the assistant to the access check
and repeats the lookup using the same two-second deadline as the write.
For a group assistant,
`sharedAssistantAuthority` also checks membership of the owning and paying
groups. Server confirms access before returning a saved result or appending
a new event.

## Private session access

Use [`@opencrane/conversations-sessions-access/private`](../sessions/access/src/private-session.ts)
for the extra checks on a private chat with a group assistant. Server still
checks the member and participation. `creationEvent` reads only the first
event of a stream. It uses the supplied deadline or ten seconds from the start
of that read. `privateSessionCreation` can reuse the conversation creation
event and reads the assistant creation event. Personal assistants skip the
group checks.

For a group assistant, `requirePrivateReader` checks the requester before
asking for permission to use the assistant. Scope `privateSessionReader` to
one member and one list request. It reuses the assistant event and permissions
per assistant but checks the requester on each private chat with that assistant.

`sharedAssistantRead` records the owning group's position. It checks membership,
the receipt for the assistant's creation and permission to use it in parallel.
It propagates an unavailable check, raises `AuthorityApplying` for a missing
receipt and raises `GroupRefused` for denied permission. After success it
checks membership again if the group changed during those checks. Reads need
no paying group check or two-second write check.

For a write, `writePrivateSession` loads the creation events and checks the
requester before starting its two-second check on the member, assistant and
owning group. Stop requires active membership and read access. For other
writes, the paying group must match the assistant. `sharedAssistantAuthority`
adds the paying group to the check and verifies membership of each distinct
group, then the creation receipt and assistant permission. A changed access
record or an expired check prevents the write. Keep conversation history
outside this check. [Server](../../../apps/server/src/chat/routes.ts) repeats
the returned check before confirming chat access.

## Participation

Use `@opencrane/conversations-participation` for membership, participation and close
checks. [People](../../people/main/README.robot.md#initial-chat-participants)
builds the initial join map from the creation event. The
[access reader](../participation/src/access.ts) checks current participation.
Both functions are named `conversationParticipation`. Only the reader accepts
a member and chat ID.

Verify older records against the event store before applying newer changes
from `participation-<id>`. A removal ends the current join.
[`conversationHistoryPosition`](../participation/src/participation.ts) uses
the current join as the start of visible history except in a shared side
chat, where it uses creation. The current join still decides access.
Startup checks that the conversation worker has caught up with older closes.

For inherited access, `requireInheritedChildAccess` checks the creator’s active
membership and the original parent joins for both creator and reader. A new join
cannot restore inherited access. Explicit child joins are checked separately.

### Invitations and closure

Use `@opencrane/conversations-groups/participants` for participant lists and changes.
Import `closeCommand` from `@opencrane/conversations-closure` and
`canAdminCloseGroup` from `@opencrane/conversations-closure/group-access`. Server identifies the
member. The live chat and context connections use `validChatSession` to
check the organisation, expiry and silo.

[Participant changes](../groups/src/participants.ts) require the reviewed
access position. A group or side chat can have at most 97 participants. Inviting
someone to a side chat requires acknowledgement that earlier messages will be
shared. Load saved changes and closures before the two-second check. Watch the
requester, participation and any inherited access. For a new invitation, also
watch the person joining and check for newer close events. After closure, a
member can still leave and the creator can remove someone.

[Closing a conversation](../closure/src/close.ts) checks the saved command
and first close before checking permission. A retry can return the original
position only after that check. A conflict reloads the facts for up to three
attempts. An [Owner or Admin](../closure/src/group-close-access.ts) can close a
group after its creator leaves the installation. Read the creator's position
before checking membership and verify it again within the two-second write
check. This exception grants no permission to read the conversation.

After a chat closes, [Server](../../../apps/server/src/chat/commands/close-cleanup.ts)
passes its saved rows to
[`@opencrane/conversations-closure/history`](../closure/src/closure-history.ts).
Import [Assistant and SavedTurns](../closure/src/closure-history.types.ts)
from `@opencrane/conversations-closure/history/types`.

Count human requests in order. Read only the author kind from
[the saved message contract](../../events/conversations/turns/src/messages.ts).
Other message fields may differ on earlier records. Separate reports of a start, saved endings
and cancellations by cleanup. A private exit counts only when the computer
bridge reports it for the original computer. Wait for that exit or loss of
the computer before recovering the ending of a private turn.

Server retains the 32 actions and one second per pass. It checks the computer
history and position before failing a request that appears never to have
started. The conditional append still uses the latest conversation position,
excluding membership rows. See [closure and recovery tests](../../../apps/server/test/computers/control/bridge/bridge-control.test.ts).

See [changes to a side chat](../../../apps/server/test/conversations/children/requests/child-participants.test.ts)
and [closure after departure](../../../apps/server/test/conversations/bridge/access/orphan-close.test.ts).

## Message commands

Use `@opencrane/conversations-writes` for creation, messages, Stop and saved
history. `chatCommand` checks saved command facts and attachments before invoking
the server’s final access check. It checks the original sender and payload on
a retry and verifies the saved event after an append. Only the requester may
stop a turn. Messages allow up to 32,000 characters and 100 attachments.
Messages and Computer reports import `storageSafeTextSchema` directly from
[`@opencrane/events-fields/storage-safe-text`](../../events/fields/src/storage-safe-text.ts).
It rejects NUL and unpaired UTF-16 surrogates before the caller applies its own length limit.

`chatHistory` reads conversation records and separate close events in saved
order. Load that history before the final write access check. The server still
checks access before returning any history to a caller.

### Selecting the next message for a computer

[Server](../../../apps/server/src/chat/turns/bridge-conversation.ts) calls
[`@opencrane/conversations-bridge/input`](../bridge/src/bridge-input.ts)
on the saved chat rows. Skip completed, failed and budget-stopped messages.
A normal Stop skips a waiting message but still needs to reach a started
turn. Send the first remaining message in a frame with type `startTurnFrame`.
The Computer still needs a signed pass to start work.

Import [ChatRows, AgentSession and Upload](../bridge/src/bridge-input.types.ts)
from `@opencrane/conversations-bridge/input/types`. Cleanup reads the same ordered
chat records as delivery.

Check the saved session before including uploads. Exclude assistant output
and recognise file delivery only for the current computer. A turn can use
only permitted uploads from before the message, narrowed to its selected
file IDs when present. Send at most the last 100 and report how many were
omitted. Server handles sockets, object reads, current control checks
and signing. See [the upload restrictions](../../../apps/server/test/conversations/bridge/access/saved-upload-guards.test.ts)
and [budget stops](../../../apps/server/test/budgets/stops/bridge-budget-stop.test.ts).

## Showing messages

Import `chatDisplayData` and `hasDisplayText` from
[`@opencrane/conversations-history-public/display`](../history/public/src/display.ts).
Only send the checked fields to a reader who has access to the message.

Only the [history route](../../../apps/server/src/chat/live/history.ts) imports
[`@opencrane/conversations-history-public`](../history/public/src/rows.ts).
`loadHistory` reads the latest join and the requested page. It restricts the
page to the history available from that join. Use one ten-second limit for
loading. These facts alone do not grant access.

Server checks the caller again after loading, including after a failure.
It compares the current join with the one used to select the page before
calling `displayHistory`. A socket subscription supplies its last checked
join position. Both paths use [`chatDisplayData`](../history/public/src/display.ts).
Only assistant sessions ask Server about the dispatcher. See
[the access checks](../../../apps/server/test/conversations/access/permissions/README.md)
and [the HTTP and socket tests](../../../apps/server/test/conversations/messages/chat-http.test.ts).

The browser contract stays in
[Protocol](../../protocol/README.md). The reader rejects unknown event types
and reserved routine sessions. A side conversation's creation details omit its
private source references. [Display tests](../../../apps/server/test/conversations/display/chat-display.test.ts)
exercise those restrictions.

The [history and list check](../history/public/src/public-history.ts) stays
inside Conversations. It checks the conversation ID and looks up
the creation record and computer status in PostgreSQL. A later page must
still exclude routine preparations. This check does not grant permission
to read the conversation.

Use `summary` from `@opencrane/conversations-history-public/list-summary` to read a title
and status from the member's visible history. The first visible message
supplies the title. A saved close takes precedence over later activity.

[`childOrigin`](../children/publication/src/origin.ts) from `@opencrane/conversations-children-publication/origin`
loads the creation record and source message before checking participation.
Both reads share a ten-second deadline. A reader who may see the child but
not the source gets a restricted reply without the parent's title or ID.
See [source visibility tests](../../../apps/server/test/conversations/children/requests/child-origin.test.ts).

## Starting a side conversation

[Server](../../../apps/server/src/chat/children/child-routes.ts) takes requests from
[`@opencrane/conversations-children-requests`](../children/requests/src/child-requests.ts).
Review checks the
requester's own human message, the paying group and each participant's join
before that message. Commands that start or retry the side chat load the
required history before the two-second check on the member, participation,
assistant and relevant groups.
The saved request fixes the original joins, source position and allowance in
euro cents. A later join cannot replace one of the original joins.

Use [`children/activation`](../children/requests/src/child-activation.ts) after saving
the first input. [`children/failure`](../children/requests/src/child-failure.ts) tracks
each attempt separately. [`children/turn`](../admission/main/src/child-turn.ts)
checks the saved request against the Computer before a turn starts.
Use `children/requests/types` for the input and budget, and `children/turn/types`
for the admitted start and its deadline.

Each stage checks a saved result before returning it on retry. Creation and
the first input precede activation. Activation checks for later closures and
for failures or a new attempt on the parent. The append repeats this check
within the original deadline. A failure record uses its own ten-second
deadline and checks again for activation before publishing. The requester
can retry a failed start up to a total of three attempts.
[Server](../../../apps/server/src/chat/children/child-recovery.ts) schedules recovery
and waits for it to stop before closing connections.

[Turn admission](../admission/main/src/child-turn.ts) checks the saved start
before assigning the payer. Import `requireThreadOwner` and
`requireFreshPrivateThread` from `@opencrane/conversations-admission-authority/threads`. These checks
reject a thread from a different requester or chat and prevent reuse when
the session requires a fresh process.

See the [activation races](../../../apps/server/test/conversations/children/activation/child-activation.test.ts)
and [retry checks](../../../apps/server/test/conversations/children/recovery/child-retry.test.ts).

### Sharing reviewed text with the parent chat

Only the [Server routes](../../../apps/server/src/chat/commands/publications.ts)
use [`@opencrane/conversations-children-publication`](../children/publication/src/publications.ts).
After Server checks the signed-in member, `load` checks access to both
conversations and reads their histories. Only then does Server check the
[review or publication command](../children/publication/src/publication.validators.ts).
`review` checks the parent's
audience and the selected result. The signed review lasts ten minutes and
binds the person, silo, conversations, source, text digest and access position.
An interim review can omit the source. Neither type of review accepts files.

Tests read the decoded review with
[`bindingSchema`, `publishInput` and `reviewInput` from `@opencrane/conversations-children-publication/checks`](../children/publication/src/publication.validators.ts).
It checks the fields and whether the source is complete. Only the publication
handler verifies the signature and checks access.

`publish` checks the signature and current read access before returning a
matching saved result. New writes require current posting permission.
Capture the global log position before refreshing the child and parent
histories. Check membership and participation within two seconds, then
verify the review is still current. One conditional append records
`conversation.child_result_published` for the human publisher at both
the checked parent position and the checked global position.

Retry only a definite conflict, within the original ten seconds. Check the
stored event before reporting success. A changed or failed source, a closed
parent or a different audience can stop a new write. See
[publication cases](../../../apps/server/test/conversations/children/delivery/child-publication.test.ts) and
[replay and visibility checks](../../../apps/server/test/audit/tasks/audit-child-publication.test.ts).

### Recovering an unfinished request

Use [`@opencrane/conversations-children-recovery`](../children/recovery/src/recover-child-requests.ts).
Import `ChildRequestOptions` from
[`@opencrane/conversations-children-requests/types`](../children/requests/src/child-requests.types.ts).
`recoverPage` reads up to 32 rows from `child_requests_v4` in PostgreSQL.
It returns the last position for a full page and zero after a shorter page.
An abort stops the scan before the next request. The projection only tells
the reader where to look.

`ChildRecoveryRow` accepts the position as PostgreSQL text or as the number
from a saved event. Check the position once before advancing the page.
Invalid or unsafe positions stop the scan before it can read another request.
`recoverChildRequest` checks the silo, parent, event ID, child ID and first input
against the original event at that position. It loads the attempt from parent
history. A failed attempt stays stopped. For an unfinished request, the same
commands check current access before saving a missing creation, first message
or activation. Recovery never starts a turn.

A confirmed closure, loss of access or changed request can record a failure.
Check for activation before recording the failure and again before each
attempt to append it. A race or an unavailable check leaves the request
queued. Server increases the delay between passes up to 30 seconds.
Keep private input out of logs.
See [the recovery tests](../../../apps/server/test/conversations/children/recovery/child-recovery.test.ts)
for changed references, lost replies and competing workers.

### Spending limit for a side conversation

Use [`allocateChildRoot`](../children/requests/src/child-root.ts) from
`@opencrane/conversations-children-requests/root` with the current actor for this silo
and event store. Server supplies the computer, generation and thread.
Load the provider choice and computer history within ten seconds, before
checking the saved activation. Check access even if preparation failed.
Use the payer, first input and allowance in euro cents from the saved request.
Reject a remaining desktop control record, a different generation or a thread
used for another request. Check the requester's right to use the model with
the history already loaded.

[Models](../../models/main/src/budgets/actor.ts) owns `BudgetActor.setRootAllowance`
and the [budget append](../../models/main/src/budgets/root-budget.ts).
While the request waits to be saved, keep the same two-second deadline.
The actor repeats the check on the model choice, computer position and
activation before returning a saved allowance and before writing a new one.
A changed request cannot replace an existing allowance.

Run [the preparation tests](../../../apps/server/test/conversations/children/activation/child-root-preparation.test.ts)
and [the allowance tests](../../../apps/server/test/conversations/children/activation/child-root.test.ts)
with the [test services](#tests).

## Turn delivery

[Tool delivery](../tools/src/tool-delivery.ts) exports `toolsForMessage` and
`mayOfferTurnTools` from `@opencrane/conversations-tools`. Server
supplies a map for the current connection and a function that prepares the list.
A repeat of the same turn in the same conversation returns the saved list.
A different turn replaces that entry only after preparation succeeds.
The list alone grants no permission to call a tool. The session must allow
reviewed tools and have an access binding for `mayOfferTurnTools` to return true.

Run `nice -n 10 npx vitest run apps/server/test/conversations/turns/tools/turn-tools.test.ts` to
check repeated delivery and which sessions can receive an offer.

Use `reportSchema` and `maxReportTextLength` from
`@opencrane/conversations-reports/schema` to check the report and the
limit of 128,000 UTF-16 code units across one report or a batch.
Import `ComputerReport` from `@opencrane/conversations-reports/types`
for the parsed result. Use `ComputerReportType` from
`@opencrane/events-conversations-reports` for the names.
Only the writer needs `reportData` from `@opencrane/conversations-reports`
to select the fields saved with each event.
Preserve the parsed field order because replay checks digests saved before an upgrade.
Check the complete Computer report before reading its payload. Each report
kind has a fixed set of fields for the saved event. Server checks the
requester, turn, Memory policy and report sequence. It also decides whether
to publish files and whether a replay needs a new event. The [tool tests](../../../apps/server/test/conversations/bridge/reports/tool-reports.test.ts)
cover forged reports and [shared chat tests](../../../apps/server/test/conversations/shared/shared-child-reports.test.ts)
check the admitted turn.

[Report checks](../bridge/src/bridge-report-kind.ts) in `@opencrane/conversations-bridge/report-kind`
tell [Server](../../../apps/server/src/chat/bridge.ts) when a restricted turn
must wait for its isolated process to exit. Routine starts have a sender attempt
and follow the routine's own rules.

[`requireTurnMember`](../admission/authority/src/turn-authority.ts) notes the requester's member stream
position before reading membership. The read and the position check share a two-second
deadline. Inactive membership raises `TurnAdmissionRejected`. A successful read returns
the same check for the caller to repeat before proceeding. Only the member stream
is watched here.

Import `ReportRejected` from `@opencrane/conversations-turns/report-rejected`.
The [server bridge](../../../apps/server/src/chat/bridge.ts)
uses `instanceof` to distinguish a permanent refusal from a temporary failure to save a report.
The report reader and turn checks must share this constructor.

`childRequestHeld` keeps a new child waiting for activation and the private gateway command URL.
Older records without a matching intent retain their legacy behaviour.
[`chatWrite`](../turns/src/write-priority.ts) waits for active reports before Stop.
Later reports wait for
pending stops on the same store and conversation.

`recordBudgetRefusal` writes one `decision.recorded` per refused turn. Recovery
checks the saved computer closure, requester and decision before reusing a
refusal. A conflicting context or an expired deadline stops recovery.

## Tests

Run the [package checks](README.md#how-to-run-or-test-it) from the repository root.
Install the test NATS binary with `sh scripts/fetch-nats.sh` for tests that load
saved conversations. The group assistant, child conversation and budget recovery
fixtures also use Docker for OpenFGA. Set `PG_TEST_URL` to a test PostgreSQL
server where the fixtures can create and remove disposable databases.

- [Saved command test](../../../apps/server/test/conversations/summary/chat-summary.test.ts) checks repeated requests and reports.
- [Stop](../turns/test/write-priority.test.ts) checks independent conversations.
- [Group assistant test](../../../apps/server/test/conversations/shared/shared-assistant.test.ts) checks private access and payer removal.
- [Side conversation test](../../../apps/server/test/conversations/children/requests/child-summon.test.ts) covers recovery and activation.
- [Budget refusal test](../../../apps/server/test/budgets/stops/budget-refusal-restart.test.ts) covers a lost decision.

See the [chat contracts](../../../apps/server/src/chat/README.robot.md) for delivery.
