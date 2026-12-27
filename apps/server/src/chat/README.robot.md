# Chat contracts

The Account read uses the same incremental `team-` summary as chat to find current
membership and its local or identity-provider source. It reads saved facts for projected
group candidates and checks the group projection position before returning the list. See the
[Account contract](../onboarding/README.robot.md).

Personal tool preparation and missing-key notices share
[the turn access checks](../../../../libs/tools/offers/README.robot.md#turn-access).
`assistant_not_allowed` notices contain a server id and safe server name, never an
account name. Consent does not replace either requester or assistant server grants.

[Conversations](../../../../libs/conversations/main/README.robot.md#chat-lists-and-personal-choices)
checks colleagues, personal choices and saved commands. Server checks current
access before requesting progress. Look up the member’s choice for the current
join first, then a visible chat command.

`GET /api/conversations` includes one completed own welcome with `kind: welcome`,
its welcome id, `/welcome` route, fixed title, completion time, zero unread count
and archive position. It uses the same section, title search, limit and signed
cursor as ordinary conversations. A welcome archive change invalidates an older
cursor. A pending welcome completion or archive projection returns
`access_applying`; unrelated survey or persona saves leave the row readable.
A [list read](lists/conversation-list.ts) checks
membership after loading the row. The
[conversation reader](../../../../libs/projections/conversations/list/README.robot.md)
supplies possible matches and checks visible positions. No conversation or participant row is created.

`POST /api/conversations/:conversationId/messages` checks personal welcome completion
through `surveyHistory` from `@opencrane/agents-personal-onboarding/history` before saving a message or starting assistant work.
An unfinished or skipped welcome returns HTTP 409 with
`{status: "refused", reason: "welcome_required"}`. Stop commands, shared assistants,
human chats and routine delivery retain their existing rules. The check reads history
before the final short write access check and changes no Memory permissions.
The route uses `@opencrane/conversations-writes` to save the checked message.

For chat context and assignment updates, [Server](commands/personal-chat-setup.ts)
checks restore mode, assignment and welcome. It uses
[`@opencrane/conversations-sessions-personal`](../../../../libs/conversations/sessions/personal/src/personal-chat.ts)
to check the member's and assistant's grants for the current chat model.
On a send, [Server](routes.ts) uses
[`@opencrane/conversations-sessions-personal/access`](../../../../libs/conversations/sessions/personal/src/plan-access.ts)
to check permission before confirming the selected offer with Models. If the personal model differs, both also need access
to that model before the server asks Models about a plan. Losing only that access leaves
company chat available. No plan is offered during a drain or pause, without a paying
group or during an administrative stop. With a simulated provider,
a linked account returns `chatGptTrial` until its model completes a reply. Then it
returns `chatGptPlan`. Each contains an opaque `offerId`,
`organisationLimitReached` and an optional verified email. The server names the model
in the signed offer request (`personalModel`) and the active model allowed by chat
policy (`organisationModel`). Optional `usage` shows current plan limits for the
same sign-in. Missing or invalid readings leave the offer available.
Both can identify a refused or unconfirmed reply
and its safe reason. At the organisation limit, a member without either offer gets
`personalChatIssue: spending`. Reads never request a message reference, renew a grant
or run a provider test.

With a test provider, a private message can include `useChatGptPlan: true` and
`chatGptPlanOfferId` set to the ID shown at selection. Omit both for organisation
payment. Only the chat creator using their own personal assistant can choose the plan. Managed-only installations require an active chat model after switch-on.
The server checks the session, origin, posting permission, welcome and model grants
before asking [Models](../../../../libs/models/main/src/admission/chatgpt/plan-client.ts)
to confirm the choice. An explicit personal turn keeps its own
model and skips the company provider binding. An ordinary turn keeps that binding.
It rechecks write access after confirmation. Return HTTP 403 with
`personal_plan_refused` when the offer is missing or stale, the personal model is
no longer allowed, or Models refuses the plan. A new sign-in invalidates the
earlier offer even if the verified email is the same. The browser checks membership
and conversation access again before recovering the draft and asking for a new choice. Keep a generic refusal for a conversation outside the member's own
personal session. Missing configuration, transport errors and invalid results
return HTTP 503 with `personal_plan_unavailable`. Neither saves a message or retries.

Message commands accept up to 100 file ids with text, or files alone. Each id must
name a scanned upload by the sender in that conversation. Chat history and live updates
carry the optional `scanWarning` from `file.uploaded`. The server reads these file
events before its short write access check and saves one `message.posted` event.
The event stores the message as bounded plaintext `utterance`; no conversation key is needed.
The bridge uses only that message's files. Older messages without file ids keep
their earlier delivery behaviour. A retry compares the ids, text, execution mode
and any personal plan reference. Only the server command context can supply
that reference. Changing payer or submitting a replacement offer under a saved message
ID conflicts with the saved message (HTTP 409).
The computer cannot add it or replace it during turn admission.
The change status route checks access and the caller's earliest visible position.
Before the feed catches up, it reads the sender's original saved message by its
command id and returns its position with `projection.content: applying`.

## Session settings

[admission.ts](../../../../libs/conversations/admission/main/src/admission.ts),
[child-turn.ts](../../../../libs/conversations/admission/main/src/child-turn.ts),
[tool delivery](../../../../libs/conversations/tools/src/tool-delivery.ts),
[turn input](../../../../libs/conversations/bridge/src/bridge-input.ts),
[Conversation delivery](turns/bridge-conversation.ts) and [turn credentials](credentials/turn-credentials.ts) read `sessionConfiguration`
from the events library. Server retains the socket, object reads and delivery.
Conversations selects a pending message and assembles the text and permitted
files before Server signs the pass.
[Session creation](../../../../libs/conversations/main/src/sessions/session-creation.ts)
and `@opencrane/conversations-sessions-access/private` share the assistant schema
and payer comparison. Server checks permission to use the assistant before
reading its creation event, then repeats the check within the original write
deadline for both new requests and retries.
[Memory privacy](../../../../libs/memory/turn-privacy/README.robot.md#saving-reports)
checks the saved session before Server can hash or store report content.
Personal Memory replies, command results and checked files use the ordinary saved report path.
[Conversations](../../../../libs/conversations/reports/src/computer-report.schema.ts)
checks the report. The [report mapper](../../../../libs/conversations/reports/src/computer-report.ts)
selects the event fields. Server checks authority
and handles replay, file publication and the conditional append.
`turns/bridge-conversation.ts` offers the fixed Recall, Remember, Correct and Forget definitions
from the reviewed, free Allow policy on personal Memory turns. It shares the ordinary
tool-list size limit with other reviewed tools. Memory-free, shared and routine turns
keep their existing offers. Personal Memory tool preparation reuses saved grant and assistant events and reads
later changes. It uses the shared catalogue reader. Membership reads select only
the member and ownership streams. It checks the original saved positions before
offering tools.
Ordinary personal threads do not start the isolated Recall
discovery exchange. The gateway checks the signed turn and saved grants on every call.
Turn frames use the assistant kind checked from its creation event before choosing
attachments. The open-conversation read does not supply that kind. Personal Memory
turns keep the current message's checked attachments; shared assistants still receive none.
Forget removes a fact from future Memory reads. It does not erase saved replies, command
results or files that include that fact.
Shared, group and routine refusals retain their existing rules.
[turn-threads.ts](../../../../libs/conversations/admission/authority/src/turn-threads.ts) keeps the existing requester binding and fresh-process reuse
checks, using the configuration's process field for new admission.
Deployment qualification stays outside the pure function. Explicit memory-free
requests retain their separate offer suppression. Initial memory still excludes
turns with a spending root. All current authority checks keep their original order.
[Conversations](../../../../libs/conversations/main/README.robot.md#private-session-access)
requires the creator for private reads and writes with a shared assistant.
`sessionPayer` exempts shared subchats. The configuration has no audience field
and makes neither ownership decision.

## Closing a conversation

Authorised conversation list rows include `canClose`. It is false once the first close
is saved. Direct participants can close. Groups require the current creator and
`manage_participants`, or an Owner or Admin after the creator has been removed from
the installation. Private sessions require their requester. The browser uses this
field only to show the action. The command repeats the access checks.

`POST /api/conversations/:conversationId/close` accepts only `{id}`. Server passes the signed-in
member to [Conversations](../../../../libs/conversations/closure/src/close.ts),
which binds `closedBy` to that person and saves one `conversation.closed` on
`conversation-<id>`. Either current direct participant may close. Only the
current group creator or the session requester may close their chat. An Owner or
Admin may also close a group after its creator is removed from the installation.
That exception grants no participation, history or file access and returns only
the saved close position. Direct and private chats have no such exception.
The server reads the latest joins from `@opencrane/conversations-participation`.
Ordinary closers need current membership, participation and read permission. A group creator
also needs `manage_participants`. Shared sessions retain their requester and
assistant-group checks.

The command loads chat history with its ten-second budget before the short
access check. That check watches only streams that grant access. A competing
content append makes the command reread facts. Later close commands return the
first saved position; a repeat with the original id returns its own saved
position. `GET /api/conversations/:id/changes/:commandId` finds a saved close
before the read table catches up. It does not start cleanup or another turn.

The exception loads the caller's saved role before the short write check. It watches
that member, ownership and the removed creator's membership. Rejoining the creator,
removing the caller or changing their role during the check refuses the write.
An Admin participant sees the existing close review through `canClose`. Other
Admins can submit a known group id without learning its content; no administrative
conversation catalogue is added.

Closing keeps history and authorised saved files readable. The
[bridge](commands/close-cleanup.ts) asks [Conversations](../../../../libs/conversations/closure/src/closure-history.ts)
which turns ended and which private processes exited. Server reads the computer
history, records missing endings and sends Stop to the original ready computer. Desktop view checks end access for the closed
conversation while other conversations keep their own leases.
Closing a group refuses new participants. Its creator may still remove someone,
and another participant may leave. The saved removal revokes history access before
the read table or permission service catches up.

Cleanup visits at most 31 human inputs per pass and keeps one action available
to repair a missing computer ending. It carries the input position and any
unsettled work through a complete sweep. A finished sweep can stop retrying
once every input and terminal is settled, including chats with more than 32 inputs.

## Computer report receipts

[Report handling](reports/reports.ts) checks the assistant and the saved turn
before each append. For an older Computer without `previousSequence`,
`reportPosition` reads saved receipts for this silo and Computer from the start
of the log to the current position. A gap still prevents the next report.
Newer Computers use the last sequence in the chat summary.

A batch can combine up to 64 consecutive pieces of compatible text. Keep each
original receipt so a reconnect can safely split the batch. Confirm the saved
event id and digest before the [bridge](bridge.ts) acknowledges the write.
[Report tests](../../test/conversations/bridge/reports/report-batch.test.ts)
cover different groupings on replay.

## Spending stops on the computer connection

The [status route](budgets/budget-stops.ts) checks the member again after
reading the saved chat and spending records.

Use the same [saved stops](../../../../libs/budgets/stops/src/pending-budget-stops.ts)
for [new work](turns/bridge-conversation.ts), [polls](turns/bridge-poll.ts) and
[approval replies](approvals/bridge-approvals.ts). Only [the bridge](budgets/bridge-budget-stops.ts)
tracks sends on this connection. Wait at least one second between attempts for a turn.
A successful send cannot prove the computer stopped.

## Approval cards

[The route](approvals/approvals.ts) checks membership and passes the first visible position
to [Tools](../../../../libs/tools/approvals/src/requests.ts). The listing and the
card reads share one ten-second deadline. Server sets `requesterOnly` for a
shared child conversation and keeps the origin and CSRF checks on POST.

## Original call status

`GET /api/conversations/:conversationId/tool-requests/:logicalRequestId` reads
saved Ask approval and permit histories before one final participant access check.
It compares the request position with the person's current participation interval.
Call status belongs only to the requester in every chat. A missing call receives
the same refusal as another requester's call. Bad saved evidence never proves
non-dispatch. The route checks current access after every history read,
including a failed read. A removed or foreign caller receives the same refusal for
saved and missing calls. The reply excludes tool arguments and results, and the
route never saves an event, wakes a bridge or releases a credential. An authorised
reader receives 503 after a failed saved-history read. A missing bridge connection,
receipt or live signal leaves retry unknown. After the person's access check,
Tools uses the callback from Server to ask only the original computer over its
authenticated bridge socket.
It checks the reply's computer id and
generation, then compares the saved turn, tool, connection, native call id and original
approval expiry. Two readers see the same private hold. The bridge reply contains no
request bytes. The GET never sends a replacement call.

The retry POST checks the same saved proof and live signal before saving
`approval.retry_requested`. It reads the original history before the short write
access check. A missing hold or mismatched turn, computer, call or tool returns a
conflict. The bridge keeps watching an uncertain approval until its original
deadline. After the saved retry event, it wakes the original held response. The
computer renews the turn pass, and the gateway checks one new permit. An uncertain
watch ends at the original approval expiry, even without non-dispatch proof. Tabs and
repeated bridge wakes share the same saved decision.

## Dispatcher readiness in chat

Assistant session history and the existing WebSocket `ready` frame carry
`dispatcherReady`. [The readiness check](live/dispatcher-status.ts) returns
`false` when the dev stack's dispatcher marker is missing or
does not match the recorded dispatcher PID and process start. This rejects a stale
marker after its PID is reused. After checking access, [Server](live/history.ts) lets
[Conversations](../../../../libs/conversations/history/public/src/rows.ts)
ask for this status when preparing the page.
The live subscription checks it on its existing 100 ms cycle and sends a new `ready`
frame when it changes, even if no conversation event was saved. Direct and group
chats report `true`. Production has no dev marker and reports `true`.
`test/conversations/messages/chat-http.test.ts` checks the HTTP reply and both live readiness values.

The [server contract](../../README.robot.md) describes the existing chat commands.
The [qualified start contract](../../../../docs/process/p4-15-pr5g/README.robot.md)
describes personal execution-mode selection, initial input delivery and its checks.
Qualified personal starts use the existing one-use memory consumer after loaded evidence.
After signing and checking access again, [Server](credentials/turn-credentials.ts) calls
[Conversations](../../../../libs/conversations/history/replies/src/initial-reply.ts)
in the same process to prepare the initial input and check the encoded sizes.
The private bridge acknowledgement carries the rendered input with its short-lived pass.
Memory-free and shared work cannot receive this field. Generated memory output is still
refused by the ordinary report writer. The backend fixture below checks recall delivery.

Credential renewal recognises a saved `agent.turn_started` for the same turn. For a
numbered start, it also requires saved initial-load evidence. The runner resends the
same report number when renewing; an equal or later number can renew only after that
load. A larger number cannot bypass missing initial-delivery dependencies or qualification
withdrawn before preparation. Without loaded evidence, replay still refuses initial delivery.
Renewal decides from saved start and initial-load evidence before recall preparation.
It does not repeat recall discovery or prepare or resend initial memory, and needs neither
the memory read database nor the member feed. The existing loaded-reference and membership checks still
run before and after signing. Older starts without report numbers predate initial delivery
and remain renewable through the same access checks.

`test/memory/delivery/access/recall.test.ts` renews a recall turn through the real computer channel.
It checks one grant reply, no repeated discovery or input, and unchanged memory evidence.
Correct, Forget, removal and Stop each refuse renewal before the withdrawal reaction runs.

The withdrawal fixture now supplies a disposable PostgreSQL memory projection, encrypted
facts, recall settings, permissions and simulated deployment qualification. Its first
native start prepares and loads memory through the production path. Later withdrawal
requests use that saved input generation. Its second session represents older admitted
work. Replacement turn cases also resume older admitted work, so withdrawal of the first
turn's memory does not change the second turn's access.

The [private reply contract](../../../../docs/process/p4-15-pr3j/README.robot.md)
defines one-use server RAM delivery beside the unchanged text-free report writer.

Check the Computer message type before choosing a receipt or report validator.
Pass the original message to that validator. For a private reply, keep the
text in memory and queue only the loss report.

[Conversations](../../../../libs/conversations/main/README.robot.md#private-replies)
matches a private reply to the recorded start, computer generation and
saved Memory input. Server retains the bytes until it checks the reader.
Private reply delivery records the checked access and scope positions, then passes them
to `authorityFence` with the original start time and deadline. Conversation messages
cannot restart that check; Stop and closure still refuse delivery.

## Live private reply clearance

Part of #97, P4-15 PR 3k. Base includes PR 4m (#867), merged at
`64586a95c`; #863 is `5e5882fed`. Delivery remains linearised at the final
authority position read, as accepted on #863.

After delivery, [private output](live/private-output.ts) retains only the exact recipient subscription and
its conversation, turn, thread, computer generation and input generation. It retains
at most 64 delivered identities per bridge. Reaching the limit clears the oldest
reply before adding another. Released text is never retained.

One close listener covers every reply on the computer connection. Clear the
delivered identities first, then wipe both pending buffers. Each pending reply
also expires if its recipient disconnects. The [disconnect test](../../test/conversations/bridge/reports/private-output-cleanup.test.ts)
checks that a late release cannot read history after the computer disconnects.

The checked memoryBridge withdrawal sends a strict id-only clearance to that original
subscription and clears matching pending server bytes. Duplicate clearance does nothing.
A computer receipt can release tracking only after this checked path ran; it cannot
select another recipient or authorise a different binding. Closing the chat or replacing
the computer clears the matching reply. Bridge loss clears all replies on that bridge;
browser loss removes its notification tracking. A new subscription receives no replay.

Tests use real memoryBridge detection and authenticated conversation subscriptions.
Rendering, streaming, admission, WebSocket history exclusion and fresh-install live
qualification remain outside this server/protocol change.

## Saved recall preparation

P4-15 PR 4m3 first split adds `preparePersonalRecallLoad` in `personal-memory-tools.ts`.
It receives trusted local caller identity and an untrusted `recall_pending` receipt.
It reads the saved computer turn, personal assistant owner and current memory policy;
it does not trust a caller-supplied turn summary, catalogue or qualification.
The deployment reader supplies measured identity and checks from its protected result.

Only `request` may cross the bridge. It repeats the strict receipt fields with type
`recall_load` and fixed recall definitions. It contains no registry, caller credential,
RAM approval or fact. `complete` consumes one exact `recall_loaded` receipt and returns
an approved local catalogue after repeating saved identity, membership, policy and
qualification checks. An invalid receipt consumes the attempt too. No receipt means
no completed preparation; completion after the original ten-second limit refuses.
The returned catalogue is not permission to release input or credentials.

Membership and memory-tool grant positions remain fixed across discovery, including
past team grants.
Conversation history loads before the two-second check over small access streams.
Saved Stop, closure, replacement and control changes refuse; unrelated activity does not.
Preparation and completion reject saved invalidated or ended memory even while the Stop
reaction is pending. They reuse `prepareLoadedMemory` to check loaded references and their
read permissions. Scope history loads before the short access check; later checks read
only new scope events. No fact is decrypted. A new load during confirmation refuses so it
cannot add unchecked references. Both return paths check the local caller after all waits.
Established MemberAccessRefused takes priority over dependency failures.

## Personal tool preparation

Personal tool choices load before `turnMemoryCheck` starts its two-second access check.
The signed turn token carries the chosen profile and choice revision. The tool offer
contains only the fields accepted by the computer's turn parser.

## Recall dispatch after admission

Qualified personal turns offer Recall, Remember, Correct and Forget from reviewed, free Allow policy
and both MCP-use permissions. The [Remember contract](../../../../docs/process/p4-15-pr4n/README.robot.md)
records Remember delivery. The [Correct contract](../../../../docs/process/p4-15-pr4o/README.robot.md)
records replacement delivery. The [Forget contract](../../../../docs/process/p4-15-pr4p/README.robot.md)
records forgetting and original receipt recovery. Shared and memory-free turns cannot use
this offer. It supplies definitions, not approval to discover tools or read facts.
The authenticated bridge accepts recall receipts only for an original delivery carrying
recall metadata. That metadata records its requester, expiry and frame size on the server.
After saving admission, `recallBridge` checks the saved requester, conversation and thread,
then invokes `preparePersonalRecallLoad`. Its separate local registration never leaves the
server. The computer keeps its own registry and caller credential.

One strict pending receipt binds the native numeric input generation and load id for this
connection. The helper verifies the computer generation against saved lifecycle evidence.
The native input generation is still separate from the saved memory input generation.
The server sends only the checked request, then waits for one loaded receipt. Duplicate,
missing, changed or refused replies cannot release input or credentials. Socket loss,
terminal reports and the ten-second pending limit abandon the attempt without resend.

Completion checks the original positions and deployment result. `confirm` repeats those
checks before and after signing credentials, retaining the original preparation deadline.
The complete frame limit includes the offered definitions and signed credentials.
The initial-memory consumer still saves loaded evidence and checks access before input.
Its synchronous release also requires the original live connection and pending attempt.
An established membership refusal remains decisive. No new event or wire field is added.

`needsPrivateExit` in `@opencrane/conversations-bridge/report-kind` reads the saved assistant kind and shared session settings.
Completed or failed personal Memory turns close their computer turn immediately.
Isolated shared and team turns still require `agent.private_exited` before that closure.
Routine turns keep their separate ending rules. Missing assistant evidence refuses.

Personal Memory withdrawal confirms local output clearance after removing the affected
turn from computer replay and disk. Server conversation history stays saved.

The joined fixture uses the production chat sender and supplies saved admission, then runs
production preparation, the bridge, computer runner, loader, proxy and scripted native
discovery. That fixture does not call a model or recall facts. The backend fixture below
now checks delivery through the real gateway. Those isolated-thread helpers keep their
deployment checks. Fixtures do not qualify deployment.

`test/memory/tools/personal-correct-forget-native.test.ts` loads the four reviewed definitions on
one personal native thread. It corrects a loaded fact, starts a new native thread to
recall the replacement, then forgets that revision. It loses the append reply and
reads the accepted original command status. The existing Correct and Forget backend
files check late replies, refused identities, Stop and later recall after forgetting.

## Real backend recall fixture

`test/memory/recall/recall-backend-delivery.test.ts` sends a saved personal turn through the production
sender, catalogue assembler, authenticated bridge, private loader and local MCP proxy.
A scripted native peer calls the real gateway and memory backend. NATS, PostgreSQL and
OpenFGA are disposable services. Saved admission and deployment observations are fixtures;
no global admission or live qualification is enabled.

The fixture checks a stored own-person fact, loaded evidence before response bytes,
denied and unknown appends, duplicate calls, replaced client identity headers, whole-page
and turn limits, and separate same-person sessions. The tests in `test/memory/delivery/access/recall.test.ts`,
`personal-recall-tools.test.ts` and the computer recall suites retain the discovery refusal
matrix. These are complementary checks; this fixture does not repeat every discovery
failure through the backend. See the [own-check receipt](../../../../docs/process/p4-15-pr4m3/backend-delivery.md).

## Routine hand-off completion

[The pending start handler](routines/routine-start.ts) binds a turn to one Computer connection
for up to ten seconds. A disconnect or a cancelled attempt ends that wait. Only
the original sender can finish the hand-off after the lease check.

`routines/routine-wake.ts` reads the saved computer claim before resuming a suspended
computer. It waits for a ready record with the same computer id and generation,
then asks the bridge watcher for its existing authenticated connection. It checks
the saved identity again after connecting. The watcher installs this internal wake
function for the server; it never creates a second computer channel. Cancellation,
replacement, control intent, a closed socket or a wake longer than 20 seconds
refuses with a fixed error. Routine preparation checks the saved owner and Stop
again after this wait. The deployed routine execution switch remains off.

The same wake deadline bounds each computer history read, resume append and
bridge connection wait. Cancellation reaches the resume command before it saves
`computer.resumed` or issues a pass. A cancelled bridge opening stops its
credential command and closes its socket. An opening shared with another caller
can continue for that caller, but the cancelled wake cannot use it.
Bridge report recovery carries the same wake signal and deadline through budget
refusal reads and the decision append. A delayed read cannot save a decision
after the wake ends. The held read test is in `test/conversations/bridge/bridge-opening.test.ts`.

The bridge completes a routine sender's one-use wait only after the matching start
is saved and its existing credential acknowledgement path finishes without refusal.
The wait lasts at most ten seconds after preparation; cancellation and socket loss
settle it as unknown. A report captures its original pending attempt before waiting.
Immediately before sending credentials, the bridge verifies worker ownership, then
checks cancellation, the original deadline and the socket without yielding. Sending
and cancellation consume the same attempt once. A late handler sends only refusal.
The sender saves `routine.run_stop_requested` with source `delivery`, reason
`start_unconfirmed` and the activation admission as its cause. The occurrence stays
occupied; this is not termination evidence. Completion is local hand-off evidence, not a run result or
proof of remote receipt. Automatic execution stays off. No memory path changes.
See [the contract and own checks](../../../../docs/process/p4-24-pr10h/README.robot.md).

## Routine Stop and finish

The saved prohibition poll cancels the exact turn's pending start wait before sending
Stop. A handler held after credential preparation therefore returns only refusal when
resumed. Unconfirmed-delivery recovery reuses that verified prohibition instead of
saving another Stop source. Recovery reads accepted open starts once per connection from
the computer summary; it grants no execution permission. Allocation, occurrence,
private thread and generation checks
still apply. Concurrent chat polls share the startup read, and later starts enter through
normal admission. Startup recovery runs while the existing computer Stop timer is active.
Finished chats do not trigger another computer-history read. Ordinary conversation history
remains outside short access checks.

The models process uses its existing budget actor to apply saved Stop and then call
checked finish. The [server contract](../../README.robot.md#saved-routine-stop-recovery)
describes recovery. This does not register production routine delivery.

Normal completion retains the computer's checked native termination marker on the
server closure. A saved routine Stop can therefore finish as interrupted even when
the computer completed before receiving cancellation. The first closure remains final.

## Saved first child turn

The [child routes](children/child-routes.ts) match the signed review to the saved request.
`childRequestHeld` in `@opencrane/conversations-children-recovery/hold` waits for the matching activation and checks that
Server has a private `GATEWAY_COMMAND_URL`. The bridge saves the computer's restricted
start report before [the client](children/child-start-client.ts) asks Agent Gateway for
admission. The request carries only the
child, input and prepared thread ids. The computer pass supplies its assistant, computer
and generation. The actor loads the original intent, current attempt and saved report,
then checks access, remaining root cents and current spending ceilings before the existing
computer start command. A lower ceiling can refuse an already allocated root.
It returns the stored root and turn binding. If capacity is busy, the gateway is
unavailable or its reply is lost, the bridge asks the computer to retry the same saved
report after a short wait. The socket stays open and no native turn starts before a pass
arrives. A saved computer start is returned on retry without saving another start.
The computer journal marks native execution before it begins. A process restart still
fails an unfinished private turn because its prepared thread died with the process.
No public follow-up or child start route is added.
