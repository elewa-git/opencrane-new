# Models and silo spending

For people, read [README.md](README.md) first.
Use `@opencrane/people` for saved membership and ownership checks.

## Permission records

The [request handler](../decisions/handler/src/decision.ts) keeps a separate
[DecisionAudit](../decision-audit/README.robot.md) for each call. Record
the verified identity only after the turn and access checks. A failed
append cannot produce a permit or a second denial record.

## Checking grant results

For lists, use `projectionCheckpoint`, `projectionStatus` and `publicGrantRow`
from `@opencrane/models-access/projection`. [Grant progress](../access/src/access-projection.ts)
compares table updates with a saved event position. Server checks access first.

Use the [shared errors](../access/src/access-change-errors.ts) through
`@opencrane/models-access/errors`. The [grant routes](../../admin/requests/src/permission-routes.ts)
match the same classes for both models and tools, so an uncertain write
does not look like a refused change. See the [error contract](../decisions/README.robot.md#grant-changes).

## Find a contract

Start with [test setup](#run-and-test) to run the checks from the repository root.
This guide covers [tool access](#per-tool-policy-p3-1), [catalogue updates](#publication-preparation-p3-4-pr-2a-part-of-45)
and [hosted tools](#hosted-image-admission-receipts).

- [Model admission](../decisions/README.robot.md) covers turn access, Memory and web connections.
- [Provider selection](../providers/changes/README.robot.md) covers saved changes,
  the last key check and retirement previews.
- [Provider admission](../providers/README.robot.md) covers activation and draining.
- [Accounting](../../budgets/accounting/README.md) describes the current charge shown in change history.
- [Usage records](../../events/models/usage/README.robot.md) define the token counts on a receipt.
  `ingestUsage` sends [provider reports](../../events/effects/README.robot.md#gateway-reports)
  to a `GatewayUsageReporter`. Keep denials and tool observations on the
  Gateway. Advance the file offset only when the writer
  confirms the record. A failed acknowledgement leaves that line available for
  replay. The installed launcher uses the
  [local reporter](../../budgets/settlement/README.robot.md#local-usage-reports).
- [Model pricing](../pricing/src/pricing.ts) supplies active models and the prices for saved receipts.
- [Spending](../../budgets/README.robot.md) covers limits, reservations and recovery.
  [Access checks](../../budgets/reconciliation/src/effect-access.ts) for a saved resolution
  run after the read settles. Only a write needs a final check before saving.
  Server calls [loadPage](../../budgets/choices/src/budget-choices.ts) before it checks
  current administrator access. The reader does not grant permission to save a limit.
  [Ceiling commands](../../budgets/ceilings/README.robot.md) match receipts to the original change.
  [Budget state](../../budgets/replay/src/state.ts) applies saved events in order.
  [pendingBudgetStops](../../budgets/stops/src/pending-budget-stops.ts) selects stops from
  rows already loaded by Server. It neither opens a socket nor reads another stream.
- [ChatGPT sign-in](../chatgpt/README.robot.md) covers linking, renewal and personal plans.
- [Tool account management](src/README.robot.md) covers OAuth, personal and company credentials and cleanup.
- [Test setup and results](test/README.robot.md) cover fixtures and recorded results.

## Spending page continuations

[Accounting](../../budgets/accounting/README.md) supplies the spending rows,
projection position and generation to the [report readers](../spending/pages/README.robot.md).
Use `@opencrane/budgets-accounting` for the database queries. Import `loadPage`
from the report's page module for public replies. The
[cursors](../spending/cursors/README.robot.md) check the report and silo.
[Server](../../../apps/server/src/models/README.md) checks access after the read.

## Private listener

[Approver](../../../apps/approver/README.md) uses `@opencrane/models-decisions-handler`
to create a request handler. `@opencrane/models-decisions-contracts` describes the
inputs and lifetime of that listener. The pricing table comes from
`@opencrane/models-pricing`. The application opens and closes the socket.

The [Ops preparation test](../../../apps/ops/test/memory/maintenance/memory-prepare.test.ts)
uses `@opencrane/memory-preparation/receiver` to check the handler for
`POST /maintenance/prepare`. A malformed request or uncertain result returns
HTTP 503 so the worker can retry. The test owns the temporary listener.

## Run and test

`@opencrane/models-members-fixture` exports `joinMembers(options, people)`.
Options contain `store`, `silo`, optional `auth` with `db`, and optional
`project(event, sequence)`. People contain `memberId`, `role`, optional `email`
and optional `displayName`. Each `member.joined` uses `member-<memberId>`;
email defaults to `<memberId>@example.test` and display name to the member id.
It returns saved `{ event, sequence }` rows in input order. For each row it
applies permissions before calling the projection. It uses `appendEvent` and
does not start the larger model fixture or its gateway.

With `PG_TEST_URL` set to a disposable test database, run the focused accounting checks:

```sh
nice -n 10 npx vitest run libs/budgets/reconciliation/test/accounting.test.ts --maxWorkers=1
```

The [private launcher](../../../infra/dev-stack/private-services.ts) supplies
Approver and [Budget](../../../apps/budget/src/main.ts) to the
[models process](../../../apps/server/src/models-main.ts). The development stack supplies its NATS command credentials, projection database, silo/OpenFGA
binding, lifecycle public JWKS file, `TOKEN_ISSUER`, state directory and private ports. On a fresh stream, the model process explicitly
records `installation-default` as the personal paying group; installation may
override it with `DEFAULT_PAYING_GROUP_ID`. Replay never replaces a stored default.
Server uses `GATEWAY_COMMAND_URL` and the existing `TOKEN_SIGNING_KEY_FILE` and
`TOKEN_ISSUER` to send signed commands. Only the
[command listener](../../../apps/agent-gateway/src/commands/README.md)
accepts them. [commandRoutes](../gateway/service-commands/src/gateway-commands.ts) binds the
budget, provider verification, personal plan and child start operations.
`gatewayCommands` selects the operation that verifies the signature and checks
the caller’s current authority. The listener receives only the four functions.
The writer and permission settings stay with their owners in the same process.
`MODEL_UPSTREAM` and `MODEL_KEY_FILE` select the dev-stack stub; the default
production upstream remains OpenAI. Dev-stack startup always selects the stub. Only the public JWKS
is read by this process. The issuer's private signing key stays with the issuer.
`apps/ops/src/worker.ts budgets` runs the projection; the dispatcher enables
settlement when `BUDGET_SETTLEMENT_URL` names the private Budget listener. An existing dispatcher needs a
controlled subscription rebuild before enabling the new handler.

```sh
bash spikes/s0-1c-real-model-smoke/scripts/fetch-tools.sh
PG_TEST_URL=postgres://postgres:test@127.0.0.1:55432/postgres npx vitest run tests/integration/models/gateway/test/gateway.test.ts
```

Fixtures use real NATS, PostgreSQL 17, OpenFGA, agentgateway and a scripted SSE
provider, each with disposable state. The real-call test is disabled normally;
`MODELS_REAL_CALL=1` explicitly enables exactly one call each to Luna, 6.1 Sol and Astra with
`Say OK.`, 16 output tokens and low reasoning (select that test alone).
Never rerun it as a normal gate. [Evidence](../../../docs/process/models-evidence.md)
records the authorised call and test qualification.

Licences: agentgateway v1.5.0 Apache-2.0, jose 6.2.12 MIT, zod 4.6.5 MIT;
all other runtime code reuses existing OSI-approved workspace packages. No new
third-party dependency version was introduced. The binary SHA-256 is verified
before every launch; the k3d relay image is pinned by OCI digest too.

P2-3 also verifies the native Codex text request shape through the real gateway:
nullable message ids, input/output text, reasoning summaries, local function
selection, parallel calls and cache/client metadata. Native Sol text turns also
carry strictly checked tool declarations (including namespaces and Lark custom
tools), top-level local custom tools and namespaces, `all_turns` reasoning context and text verbosity. These fields do not relax
the output limit or admit media, hosted tools or stored-history references.

## Native turn access

Pass [NativeTurn](../decisions/native-delegation/src/native-call.types.ts) to [checkNativeCall](../decisions/native-delegation/src/native-call-check.ts)
with the authenticated Computer, verified sequence, signed turn and original access
times. The [descendant check](../decisions/native-delegation/src/descendant-admission.ts) takes the
deadline and reuses the start time if present. A valid delegated turn still cannot
use the public route. An internal reservation also needs the submitted bytes,
call identifier and callback that records the permit.

## Personal tool choices

The [Tools command](../../tools/catalogue/README.robot.md#personal-tool-choices)
uses `choiceSubject` to address the same stream that `readPersonalToolChoice`
reads for that silo, member, server and tool. Read only the latest event so a
new Block applies even if the projection is behind. Turn offers apply
`effectiveToolMode`. Gateway decisions and the command both use `toolDecision`.
Ask uses the existing exact-action approval flow. Approval cards offer a saved Allow
only when the admin allows the tool and the person's own choice requires Ask.
The personal choice command refuses Allow under admin Ask or Block and checks that
the admin rule did not change before saving. A held call with an approval id still
needs its exact single-use approval after a personal Allow is saved. Later calls
without that id use the current personal choice.

## Access timing

Check the [release fields](../../events/tools/credentials/README.robot.md#release-for-one-request)
before confirming the selected account. Earlier audit records cannot authorise a new call.
Issuing a personal release, checking its duration and limiting the permit all use
[the same 30-second limit](../../events/tools/credentials/README.robot.md#stored-values).
An earlier account expiry shortens the release. The broker checks the remaining
time and transfers the remaining duration from the event store clock to the HTTPS clock.
[Personal delivery](src/personal-mcp-dispatch.ts) binds the outcome recorder at admission.
Only the final broker callback gives the credential to the
[remote adapter](../../tools/remote/src/exchange.ts).
The adapter holds the headers and body until TLS authenticates the peer. Both the access
deadline and the earliest permit, account or release expiry still apply at that point.
An earlier transport limit remains in force. If the Gateway caller disconnects while
TLS is pending, close the socket without sending. Once sent, the usual reply timeout applies.

The authority, paying-group, ordinary decision, credential-release and credential-send
checks use `store.clock` for their two-second access limits. The budget actor uses the
same clock for serial admission and the fallback access deadline. These checks retain
their existing two-second write limits. An `InitialMemoryReadStart` value selects the
five-second limit only for initial Memory reads. Those reads retain the caller's earlier
deadline and every saved-position check. The initial server operation remains limited to
ten seconds. Signed Memory tool passes and event appends stay limited to two seconds.
The slow-store regression charges all position reads at 150 ms, including global and
turn positions, and measures an 8,250 ms release. The older two-second read check refuses
that valid release after 3,150 ms. The separate expiry tests cover the five-second read
limit, ordinary two-second checks and earlier caller deadlines.
Other models timing remains on the real clock until its separate
migration. Tests that combine both paths start their manual clock near the real monotonic time.
The actor queue fixture starts on a whole millisecond so its exact sleep assertion
does not depend on floating-point subtraction.
`fixture` accepts `{ clock }` in a named trailing options object after `executionMode`.
The default fixture still uses real time. `accessDeadline` takes named options
`{ clock, checkAccess?, deadline? }`; budget waiting helpers accept a named clock option.

## Personal chat setup

`chatModelPolicy` checks for a drain or pause and uses `providerModelAvailable`
to check the managed model for setup and personal replies. These checks read no key.
`personalBudgetStatus` distinguishes exhausted organisation funds from an
administrative stop or missing payer. Only the first allows a personal trial or a
tested plan. A receipt, permissions change or provider change can still arrive
between setup and dispatch.

## Saved welcome completion

[Agents](../../agents/personal/onboarding/README.robot.md#completion) records `onboarding.completed`.
It calls `currentMembership` and
[`personalAssistantId`](../../people/main/README.robot.md#personal-assistant-id)
from People to check who may complete the saved welcome. Models uses the
same ID when checking personal Memory grants. Read and write access to that
collection use separate [resource names](../../events/grants/src/changes.ts)
and separate grant streams.

`seed-model-grants` handles `onboarding.completed`. It uses the existing
conditional grant writer to save `mcp_server/memory` and the member’s personal
`memory_read` and `memory_write` grants for that member and their own personal assistant. It checks
saved membership and onboarding completion. A personal assistant created later
gets its grants only after the same checks. Existing grants and revocations win.
Permission replay consumes the saved grants and creates no new ones.

`installMemoryPolicy` saves registration, discovery, review and publication for
the bundled Recall, Remember, Correct and Forget definitions. Installation grants
nobody access by itself. Only these exact definitions and review details accept
the installation system principal. Older Recall-only events remain replayable.
Installation upgrades untouched Recall-only defaults once. It can resume after
interruption and keeps later Block and unpublish choices. The catalogue watcher
renews its five-minute checks from the bundled definitions without a network request.
`readToolPolicy` shares the bounded policy summary used by `confirmCatalogueRenewal`.
It folds saved history once per retained stream, then reads only events after the
saved position. Every event still passes the tool-policy projection checks. Callers
receive a separate copy, with availability checked against the current time.
The watcher reuses this checked history when saving a failed check. Its two-second
recovery limit remains unchanged. Memory tool decisions use the same policy and
registration copy for installation defaults. Managed publications retain their full
gateway binding checks. Tool availability, review, protocol and expiry checks still run.

## Original Ask call status

[Tools](../../tools/approvals/README.robot.md) calls `readApproval` and
`approvalActivity` in Models. It also uses `invalidatesApproval`,
`activityReadOptions`, `ActivityReadOptions` and `utcInstant` so status reads
apply the same rules as a decision.

The [turn check](../../conversations/turns/README.robot.md) matches completions,
failures and Stop requests to the turn being checked. A later message can invalidate
an approval even when that turn has yet to end.

Its `readOriginalCallStatus` reads saved approval, decision, dispatch and computer
history before the server's final read-access check. The server asks the original
live computer for a retained-call signal after checking the reader's access.
Eligibility needs one proved non-dispatched permit, the same approval, conversation,
turn, tool, connection, computer id and generation, plus the original saved approval
expiry. A failed live read leaves retry unknown. A lost or replaced computer and an
ended turn report ended. The signal carries no call bytes and never authorises a send.
After `approval.retry_requested`, the gateway requires the original approval id on
the replacement request. The held proxy supplies it with the retained bytes. A new
message cannot consume that permit, even if its reviewed arguments match.

## Custom tool continuations

`src/admission/model-request.ts` accepts an optional `namespace` of at most 200 characters on
`custom_tool_call`, matching the existing function-call rule. Codex includes it
when returning the result of `functions.exec` to the model. Unknown fields,
non-text outputs and hosted tools remain refused. Tool dispatch still uses the
normal permission and saved-policy checks.

`test/model-request.test.ts` checks the exact accepted field and strict refusals.
`scripts/stage-b-read.test.mjs` checks a real Codex read and its next model request
through the gateway. See the [offline read diagnosis](../../../docs/process/stage-b-read-failure/receipt.md).

## Takeover approval cancellation

The [cancellation contract](../../events/tools/approvals/README.robot.md) checks the saved fields.

`readApproval` reuses `readComputerControl`. Only a verified control with the exact
assistant and affected turn can cancel. Computer identity before the approval request
supplies its computer id and generation, including older resume records without a new
generation. A newer replacement cannot cancel consent from a different generation.
The existing conditional append and readback save one `approval.cancelled` with
`cancelReason: takeover`. Concurrent readers and a racing decision reload the saved
result. Used consent retains dispatch evidence and cannot retry during matching control.
History loads do not add conversation or computer streams to access watches.

## Dated MCP catalogue evidence

Tool lists carry check and expiry dates; undated lists cannot authorise calls.
`tool.approval_requested.policySequence` stores the stable `policyRevision`,
not the latest MCP stream position. Unchanged checks keep waiting approvals valid.
Failed checks advance that revision, so a later successful check cannot revive an
unread pending approval. Saved drift stays held through discovery, review and legacy
publication. `test/mcp-dispatch.test.ts` checks zero fixture calls after gateway restart;
this is not a watch-worker restart test. The remaining work is listed in the
[durable hold contract](../../projections/main/README.robot.md#durable-drift-holds-48-pr-3-first-part).
The [projection contract](../../projections/main/README.robot.md#dated-mcp-catalogue-evidence)
records snapshot and expiry rules for #48 PR 1.

The shared policy reader checks complete saved definitions and hashes before keeping
review choices or renewing catalogue evidence. It binds every event to its exact MCP
server and silo. `test/codex-mcp.test.ts` seeds bad saved records to check gateway refusal
and unused waiting approvals. Model test fixtures now use complete checked definitions;
access deadlines, volume limits and gateway assertions remain unchanged.

MCP decisions use one saved history for both tool rules and review details. They do not
read the same history again for review text. Memory discovery keeps recall available
when remember is blocked, including with slow catalogue reads. The two-second deadline,
current grants and permissions, catalogue hashes and expiry checks still apply.

For local Memory reads, `memoryReadPermission` checks the thread and optional
scope with the same fields as the wire parser. `savedMemoryPolicy` reads the
saved catalogue without sending a request. Discovery selects no facts. A real
tool message keeps its original body digest and the normalised arguments used
to check approval. A local permission does not grant a dispatch permit.

Memory discovery checks recall once and uses the same checked catalogue to decide
whether to list remember. `toolDecision` supplies the existing review, mode and zero-cost
rules for both. The backend repeats its own access check; write confirmations still
read current policy. The slow-read regression keeps the original two-second lifetime.

## Per-tool policy (P3-1)

[Tool review](../../tools/review/README.robot.md) checks the installed server
history and confirms administrator access before saving a choice.
Discovery hints suggest choices, never grant access. Modes bind `connectionId`
and `toolRevision`; changed discovery resets to Block. The existing catalogue
projection replays the same fold. Org settings links each register row to its
Tools & access screen, using the authenticated GET/POST
`/api/org/integrations/:serverId/tools` interface with Origin checks on writes.

`startGateway` adds fixed, operator-reviewed `/mcp/:serverId/:connectionId` routes.
The gateway sends installed tool calls to its private listener at `/dispatch/mcp/...`.
[Models](src/mcp-dispatch.ts) checks the saved permit and access.
Use [Gateway refusal fields](../../protocol/gateway/README.robot.md) to
distinguish a denied request from an upstream failure.
`toolDispatchServices` gives that listener the silo id, event store and
`admitDispatch` on the current writer. It forwards the same request, access
check and deadline to the same queue. A personal credential limits the queue
wait separately from the time allowed for the request. The writer remains
in the same process and the event store keeps its existing credentials.
The [local sender](../../tools/local/README.robot.md) receives the installed
route and the approved request after the final checks. It has no key store.
The [remote tool adapter](../../tools/remote/src/exchange.ts)
attaches any released credential and reports the outcome before sending the reply.
Only explicitly credential-free, reviewed tools priced at zero can run. Discovery
and descriptions cannot declare a transport safe. The original JSON bytes stay intact.

Import `mcpDispatchRouteSchema` from [Tools](../../tools/dispatch/README.robot.md).
It accepts `serverId`, `connectionId`, `upstream` (host:port),
`generation` and `revisionHeader: 'x-opencrane-mcp-revision'`. Missing generation or
revision contract denies calls. The operator must qualify that backend: it must compare
both `x-opencrane-mcp-revision` (catalogue digest) and `x-opencrane-mcp-generation`
(exact running instance identity) atomically before tool execution. HTTP 409 never retries.
A declaration in an untrusted tool description is not a qualification.

[Protocol](../../protocol/tools/requests/README.robot.md) checks the call and signed
thread before Models reads the policy or decides who may approve it.

[Dispatch observations](../../tools/dispatch/README.robot.md#observations) distinguish
a gateway response from the remote adapter’s own evidence.

[Remote tool checks](../../tools/remote/README.robot.md) validate revision support and
match the HTTPS response to the original request before returning its bytes.

The final send consumes a signed, process-bound permit. Its request id links to the saved
allow decision and its requester, assistant, conversation, turn and call id. It also binds
silo, exact body digest, policy/tool/catalogue revisions, connection and backend generation.
It expires within two seconds or at catalogue expiry, whichever comes first. The saved
access callback retains the original two-second deadline. Pending permits are bounded to
1,024; expired entries are dropped before issuing another. Restart drops them all.

The final check confirms leadership and current access within the original two-second
access deadline. It consumes each pass locally even on refusal, then conditionally
appends `mcp.dispatch_admitted` to `mcp-<server>` before sending. The expected sequence
covers the same stream as `setToolPolicy`, unpublication and tool-change quarantine.
If Block or a hold was saved first, admission conflicts and refuses. If admission was
saved first, that call may proceed; the later Block applies to later admissions.
Replay never sends a call or restores the process-local pass.

The sender tries admission at most three times. It retries a conflict only when every
new row is another call's admission. [Authz](../../authz/tools/src/mcp-position.ts)
reads only rows after the checked position. The sender checks access again and
keeps the original deadline. Policy, freshness or hold changes
refuse the pass. Admission advances the write position without changing tool rules,
approval revisions or evidence dates. It therefore does not refuse another caller's
access check. The repeat-until-matching access passes have been removed.
The unchanged authority tests keep their original deadlines and volume limits.
Waiting approvals retain their stable policy revision and can obtain a fresh permit.
The final check reads no complete catalogue or conversation history. Only reviewed transport headers leave this
process; permits and caller credentials do not. A substituted backend or generation fails.
Built-in memory uses the same pass, route binding and conditional admission as other MCPs.
The dispatcher signs `x-memory-context` for that pass and sends it only to the backend.
Server uses the [shared verifier](../../memory/tools/README.robot.md#signed-tool-requests)
to match it to the parsed request. Models keeps the live permission and turn checks.
The gateway strips caller credentials and forwards only the one-use pass to dispatch.
Discovery and listing use the recall policy and preserve their original protocol method.
Other hosted images still require image admission and remain refused.
Approvals include `dispatchBinding`, the route hash, in their id. A replaced backend or
generation cannot use an old approval, including a late approval decision.
Hosted image admission, recorded lifecycle generations, configuration acknowledgement and
automatic card cancellation on lifecycle changes remain later design rows. These fixed routes
provide no image admission or installer. The P3-14 shared send gate is not merged; this small
permit check adds no spending gate and can move behind it later.

### Open items

Model and MCP admission share `currentAuthority`: current member/role, team
membership, assistant activation, conversation participation, requester and
assistant grants, and OpenFGA permission checks. Every required event must have
reached OpenFGA before admission. Decision receipts cover the requester, assistant
and team grants, including revoked team grants. Another member's direct grant
needs no receipt for this call.

Legacy model and MCP decisions share one two-second budget for computer credentials, new
computer/conversation events and the access check. The gateway stops waiting
for authorisation after two seconds, so the decision must fit within that limit.
Decisions capture a log position before reading the histories. After reading
them, they watch only the small streams that decide access, using the time left
in the same budget. `decisionActivity` reads only new computer and conversation
events after the captured position. It refuses
participant changes, a closed conversation, changes to the computer's identity or
ready state, and a stop, completion, failure or computer close for the current turn.
The recorded ready computer must match the one that supplied the token check.
Other conversations' computer turn events, file uploads/deliveries/rejections,
posted messages and output reports leave ordinary call access unchanged.
Both activity checks and the shared access check use `outputReportTypes` from
`libs/authz/checks/src/authority.ts`, including `agent.output_lost`, so their output rules stay in step.

`decisionAuthorityFence` checks only the small member, ownership, assistant,
resource-grant, discovered team and MCP policy streams. It ignores member
invitations, ownership changes for other members, changes to other team members
and direct grants for unrelated grantees. Shared spending checks the caller's
current group membership and waits for that person's changes to reach OpenFGA.
Team grants stay strict because they can supply access to the requester.
The shared `authorityFence` and `conversationAccessFence` keep their existing rules.
Decision checks repeat the activity and access reads together until neither finds
new rows. This catches a turn stop or computer close saved while harmless events
are being checked, before returning a permit. The access deadline stays fixed.
All failures caused by a relevant change retain the exact `Authority changed`
message used by the live-view checks. This design filters unrelated events rather
than retrying a reservation or a single-use approval.

`authorityFence` returns a freshness check with `include(...subjects)`, `head` and
an absolute `deadline`. Its optional fifth argument supplies earlier positions by stream
name. The shared check copies these positions and refuses changes beyond them, keeping
the original start time and caller deadline. Private reply delivery supplies checked
access and scope positions this way; it never watches the conversation stream.
Existing callers still use the starting global position.
`ownershipWriteAccess` also supplies `subjects()`, which returns
a copy of the watched stream names, including groups and grants added during access
checks. Routine allocation uses those names to detect changes during receipt confirmation
without depending on other conversations. Access rules and deadlines are unchanged.
Decision policy, approval and access reads share the
decision deadline. Store retries and budget-queue waits cannot reset it. Discovered
subjects use the same starting position. Before reservation, approval use and
final admission, a relevant change or an expired check refuses the call. A failure
before reservation holds no money. A destroyed request socket or a disconnected
client also refuses the model call before `actor.beginCall`, without holding money.
A failure after reservation releases the unsent hold at zero cents.
No permission result survives a decision. Stream summaries survive, but every
use first reads new events through its own catch-up.

Ask tools keep stricter conversation checks: a posted message or a new turn
invalidates the old approval, as do stops and closes for its bound turn. Decision
approval reads reuse the earlier conversation history, and the final activity
check catches later invalidation. The conditional `approval.used` append still
allows one use only. Approval card listing and human decisions keep their existing
read and write checks.

The tests in `test/decision-fence.test.ts` adapt the event-store probes for #164.
They cover each harmless event and real revocation through model and MCP HTTP
admission, early and late money safety, the computer-token handover, unrelated
projection delays, full-history ordering and single-use approval admission.
They also cover owning and separately granted teams, refusal when history and
access exceed their shared budget, a client disconnecting before reservation,
and a turn stopped or closed while a harmless grant is checked again.
Both routes also run through the real gateway with a decision slower than its
unchanged authorisation timeout. They check that the provider receives no call
and that no reservation or uncertain hold appears after the decision finishes
or after the budget actor checks for expired holds.
The existing gateway and server approval tests cover real gateway forwarding,
late revocation and message invalidation. The tests use disposable services and
scripted providers; they make no paid model calls.

Memory scopes are empty. Personal work retains the installation's paying group;
team turns require an explicit paying-group binding; there is no fabricated
credential/profile. Destination checks can reuse `currentAuthority` and pass the
same fence to include their own policy subjects. This branch does not yet contain
the P3-20 egress route. Counting, race and 100,000-event benchmark results are
recorded in the [authority-read evidence](../../../docs/process/authority-reads.md).
Each allow/ask/deny appends `decision.recorded` before forwarding; append failure
denies. A decision is admission, not proof of an observed effect.

`seed-model-grants` reacts to `member.joined` and `assistant.created`, appending
one `grant.given` per active model and grantee. Each command does one conditional
append; conflicts fail for ordered retry. Existing grant history, including a
revocation, takes precedence. Duplicate delivery cannot restore revoked access.
OpenFGA only projects these events; rebuild never manufactures grants.

Existing silos must run the [upgrade command](../../../apps/ops/README.robot.md#model-grant-upgrade)
before rebuilding OpenFGA with the updated model and enabling decisions.
The dev-stack startup hook belongs to the separate dev-stack change; no shared
stack files or processes were changed here.

[P3-13 evidence](../../../docs/process/p3-13-budgets-evidence.md) records isolated real-service races, replay and UI checks.

P3-19 binds model reservations to `requestId`. The decision's permit joins gateway
usage and budget settlement without reading log timestamps. Normalised gateway
JSONL contains only UUID correlation and usage or bounded failure codes, including
pre-ext_authz JWT failures without an asserted identity. Ingest is idempotent;
event-store failure preserves safe gateway evidence and denies dispatch. Unmatched
model effects raise one security alert rather than charge an unrelated reservation.
The gateway has no retry policy: a lost upstream reply stays uncertain and does
not cause another upstream attempt. The real gateway → recording upstream audit,
JWT/outage, missing observation and replay cases run in
`PG_TEST_URL=… npx vitest run tests/integration/models/gateway/test/gateway.test.ts`.

P3-2 adds event-backed single-use approvals at the MCP decision seam. The
`lossless-json-v1` reader preserves number text, sorts UTF-16 keys and refuses
ambiguous keys and malformed Unicode. The original HTTP body is forwarded unchanged.
A reviewed tool's `review` descriptor declares its action, consequence, target field
and complete list of safe scalar fields; missing, extra or nested fields refuse.
Reviews use bounded plaintext `review` and the existing digest. Neither
the model nor browser supplies approval authority or replacement review text.

`approvalCards` includes the saved `turnId` in each card. The browser uses it to
check whether that turn stopped. Callers must supply `approvalRows` containing
the discovered approval request events; this function never discovers them by
scanning the silo log.
`approvalCards`, `readApproval` and `decideApproval` replay approval streams; reads
record expiry/cancellation through conditional appends. With `readOnly: true`, cards
use the same checks to display terminal state without saving or granting retry.
Shared child callers set
`requesterOnly: true` on `approvalCards`. It excludes other requesters before
loading approval history or reading their review. Existing callers retain their
current behaviour. Safe shared approval metadata is deferred to a later contract.
A request is bound to silo,
requester, conversation, logical turn, assistant, server, tool/schema revision,
stable tool rule revision, connection/profile and argument/review digests. Only the original
requester can decide. A current authority fence precedes consumption; audit and a
final fence precede forwarding. A lost acknowledgement burns authority. Consumption
means outcome unknown until a later feature supplies trusted effect evidence.

The P3-1 credential-free connection is the supported fixture here (`profile: none`).
No credential or tool-charge stage is invented: P3-8 owns those, and must reserve
before consumption and audit credential release before forwarding. P3-5 owns native
Codex waiting, grant renewal, notification and continuation; this slice never
redispatches from replay. Ask admission needs no conversation key. Malformed reviews and mismatched digests
still refuse reads and decisions.
The shared gateway fixture is exported as `@opencrane/models-runtime-fixture` for API tests.

P3-15 adds `readEffect`, `listEffects` and `resolveEffect` for monetary uncertainty.
The command conditionally appends one evidence-backed resolution on the effect
stream; `settle-budget` applies it through the fenced budget actor. Conflicting
observations preserve the largest charge once and flag the disagreement.
Status reads replay safe metadata and evidence references without provider calls.
Lists read only `budget-<silo>` and `effect-<permitId>` for each saved reservation.
They keep reservation order and include settled reservations and unknown holds.
Details and resolutions already read these exact subjects; none of these reads
replay chat history. List and detail reads share a ten-second deadline across
their subject reads and fail closed on expiry. Resolution writes keep their
existing two-second membership check and conditional append.
[The HTTP contract and source evidence](../../../docs/process/p3-15-reconcile.md)
cover the screen binding, refusals and remaining live qualification.

## Waiting tool calls

Computer Ask calls (`x-opencrane-tool-mode: ask`) create approvals with a 15-minute
expiry. Retries carry `x-opencrane-approval-id` through the gateway and may consume
only that approval. A changed approval or an Allow policy refuses the retry.

A retry carries the approval id from its first call. The decision service computes
that id from the current tool review, arguments and turn before writing anything.
A mismatch is refused and creates no approval card. The existing approval remains
bound to its original action.

Approval card reads accept an inclusive `fromSequence` from the caller’s current join.
`readApproval` also returns `requestPosition`, so decisions can refuse an older request.

Approval reads also return `conversationPosition`, the last conversation record checked
for request invalidation. `decideApproval` requires those checked facts from
`readApproval`. It checks only later records and the current tool policy, confirms the
small access streams, and checks later activity again before its conditional append.
The append expires with the access deadline. The server reads the review before that
short check, so older messages cannot consume it.

## Recorded tool failures and approval actions

The [approval API](../../../docs/api/approvals.md) explains tool failure records and approval actions.

## Exact tool review

`reviewToolPolicy` accepts one exact catalogue and all tool choices. It reads the server
history once before the two-second membership check. It conditionally appends one
`mcp.server_reviewed` event. Saved retries compare the event type, actor and full input.

## Catalogue watch and dispatch holds (#48 PR 3b, first split)

[The Tools catalogue watch](../../tools/catalogue/main/src/mcp-catalogue-watch.ts) runs beside the active models dispatcher. Startup holds every
configured server until the first real capture succeeds. Startup alone does not record
a failed check or invalidate approvals. One check per server runs at a time, for at most
32 distinct servers.
`tick` schedules checks 30 seconds before expiry, at least one second apart. Each attempt
has a 30-second deadline, followed by at most two seconds to save failure. Three
consecutive failures stop automatic retries; attempts wait five seconds between failures.
Replacing the process creates a closed watch and recaptures, including the same digest.
Removing a previously successful watch saves a failed check before dropping its state.
If that save fails, the watch stays held and recovery retries approval invalidation.
All removed watches close before any save starts. Unfinished captures and unresolved
drift holds keep their bounded slots. Fresh startup still records no invented failure.
Stopping aborts discovery. Late results cannot append success or release its hold.
Dispatch also checks expiry by time, without depending on a running timer.
Renewal checks the previous expiry again after the event store replies. If evidence
expired during capture or append, the watch saves a failed check and then renews it
before allowing calls. This advances the saved approval revision even when nobody
read an approval during the gap. Uninterrupted renewal keeps that revision unchanged.

The watch closes dispatch before appending drift or failure. A failed drift append leaves
that process held. Successful unchanged checks can recover a freshness pause only after
failure was saved; they retain the newer approval revision. Saved drift and local drift
holds clear only through the restoration rules below. Existing `mcp.tools_changed`
records retain both snapshots.
The models process retains its existing database leader check. No conversation access
stream, authority implementation or authority test is changed.

This watch split does not implement in-process route replacement or instance-start
observation. Acknowledged restoration and saved reload cancellation are described below.
The current routes reload by restarting the models process. A successful recapture of
unchanged, unexpired definitions keeps the reviewed publication and its acknowledgement.
Recapture of an independently restarted backend still needs instance lifecycle
wiring. The gateway delivery helper now provides exact receipts; background delivery
and live generation admission remain separate work under #45.
Fresh-install qualification is NOT RUN. The rest of row 3 remains PARTIAL.

### Watch checks, 13 October 2026

Runtime source: `a3543e19d5e9fccebcbde49843ee1ffb0e5136f4`, based on `c92db7f9`.
Environment: Linux worktree, clean npm ci, disposable NATS/OpenFGA fixtures, the
supplied PostgreSQL test database and recording HTTP upstreams. Not a fresh install.
The tests-first commit is `d94d0b74`; its expected FAIL was the missing watch module.
PASS: initial four-file batch, 94 tests; both final changed-test batches, 45 tests each.
The capture tests also passed twice after replacing the fixture's unchecked JSON cast.
All used `nice -n 10`, one worker and the supplied `PG_TEST_URL`.
PASS: full lint (18 warnings, no errors), workspace typecheck, final models/server
package typechecks, event catalogue (132 types), Knip and changelog validation.
Both authority test files and the authority implementation match the base.
NOT RUN: full root suite, hosted CI, paid calls and fresh-install qualification.
Row 3 remains PARTIAL for the omissions above.
Logs: `/tmp/p3-6-pr3b-tests-{1,2,3}.log`, `/tmp/p3-6-pr3b-lint-final.log`,
`/tmp/p3-6-pr3b-typecheck.log`, `/tmp/p3-6-pr3b-{models,server}-typecheck-final.log`,
`/tmp/p3-6-pr3b-{events,knip,changelog}.log` and `/tmp/p3-6-pr3b-capture-final-{1,2}.log`.

## Publication preparation (P3-4 PR 2a; Part of #45)

Publication commands save one exact review reference and return the original saved position on retry.
`prepareGatewayConfiguration` is an explicit internal operation, with no worker registration.
It saves reviewed MCP entries, source positions and a digest on `gateway-config-<silo>`.
It rereads after competing conditional appends. The renderer below adds fixed model/memory routes.
Delivery and acknowledgement are deferred to the next parts. Replay calls no preparation.
`gatewayConfigurationCurrent` rejects changed sources or a replaced gateway record.
Each new generation keeps the other servers' entries from the last saved generation.
Only the server being prepared needs its latest intent. This lets two replacement
intents prepare in order even when both were saved before either preparation.

[Tools](../../tools/catalogue/README.robot.md#gateway-preparation) owns the
[renderer](../../tools/gateway/delivery/src/gateway-renderer.ts) and the
[delivery worker](../../tools/gateway/configuration/src/configuration-worker.ts).
Tools imports the route builders from `@opencrane/models-gateway-runtime` and checks
the [generation and its members](../../tools/gateway/publication/src/gateway-generation.ts) through
`@opencrane/tools-gateway-publication/generation`. The [publication digest](../../tools/review/src/publication.ts)
and [tool policy](../../tools/review/src/choices.ts) come from `@opencrane/tools-review/publication`
and `@opencrane/tools-review/choices`. [Admission](../../tools/gateway/publication/src/gateway-admission.ts) checks
the live acknowledgement and stream position before dispatch.

## Hosted registration — first part of P3-6 PR 4

`registerHosted` derives serverId from silo and commandId. It reuses saveToolCommand
for current admin permission, membership, applied IAM receipts and the two-second
access check. It reads MCP history before that check and conditionally appends
once at expectedSequence 0. Retries compare saved input and the human principal;
the saved event is checked again after store deduplication.
`hostedRegistrationChange` reads only that operation. An absent event is unknown.
Its HTTP caller must check current admin access before calling it.

Dated receipts and the admission GET are implemented below. Recheck commands and
evidence storage remain for part c. Image fetch, scans, deployment and evidence bytes are outside this part.
Fresh-install qualification: NOT RUN.

## Hosted image admission receipts

[Hosted registration and check commands](../../tools/catalogue/README.robot.md#hosted-image-admission-receipts)
use the [conditional writer](../../tools/review/README.robot.md#conditional-writes)
that verifies administrator access for tool policy changes.
The image worker and Tools own the claim and result. They keep the original event
identity `system/models`.

## Reviewed drift restoration (#48 PR 3c, first part)

Publication preparation accepts a held server only after its exact current catalogue has
been reviewed and its evidence remains fresh. This does not open dispatch. The existing
`gatewayDelivery.observe` checks the current complete generation, live process and digests
before saving `mcp.configuration_observed`; no second acknowledgement path is added.

The shared fold compares the receipt with the current intent, review revision, fragment
digest and source position. Evidence must be valid at both observation and event time.
Only then does it clear `driftHeld` and restore publication. Initial publication activation
uses this same receipt. A failed check clears freshness and advances the approval revision,
but retains an acknowledged publication whose definitions have not changed. A successful
unchanged check restores availability. Gateway membership compares the saved publication
position and complete reviewed entry, so a freshness failure cannot erase that binding.
A real tool or policy change still clears the acknowledgement and needs review and publication.

The watch keeps freshness and drift holds separately. A successful capture does not
invalidate a review merely because drift is held. It clears its local drift hold only
after rereading the restored policy, matching the captured digest and finding a receipt
whose source follows the saved drift. A failed drift append has no such position and
stays held. Restart always starts closed and records failure before recapture.
After the final policy read, the watch checks the previous expiry and counts of local
holds again. Expiry that has not yet invalidated approvals, or any hold raised during
that read, rejects the refresh. The existing failure path saves a failed check before
returning; the watch stays held until a later successful check. A hold raised again
while recovery was already held also rejects the refresh.

`mcp-dispatch.test.ts` uses product review/publication commands, a real gateway witness,
NATS, PostgreSQL, OpenFGA and a recording upstream. Restoration sends once; pending,
stale, withdrawn and failed attempts send zero requests. The replay CLI compares the
live catalogue with its rebuild without sending or appending events. Pre-drift approvals
stay cancelled. Receipt schema and fold checks also cover foreign and malformed receipts.

The later reload section covers cancellation and unchanged-other-server approval retention.
Scope is PARTIAL: hosted per-start capture, zero-TTL per-call capture and credentialed
discovery are not implemented here. Fresh-install qualification is NOT RUN. The access-check code
and its two named regression files are unchanged.

## Hosted publisher verification

[Tools](../../tools/catalogue/README.robot.md#hosted-publisher-verification) checks the
publisher, reviewed packages and vulnerability report for the
[Ops worker](../../../apps/ops/src/dispatcher/hosted-image-inputs.ts).
Tools records the image decision and reads the saved result on replay.

## Acknowledged generation admission (P3-4 PR 4a; Part of #45)

`gatewayDelivery.acknowledged()` synchronously returns the generation, recordDigest,
members and gateway stream position last confirmed by `observe()`. It returns null
during replacement, before observation, after child exit or close, and during replay.
The configuration worker exposes the same read. A newer saved request invalidates
admission through one exact `gateway-config-<silo>` position read, without history reads.

For an intent-backed publication, `mcpPolicy` checks all five generated constants,
URL ids, current member, intent and folded receipt using the existing MCP history.
An unchanged carried member retains its original receipt. Legacy publication still
requires its published flag and refuses any generated constant. Approval bindings
keep their reviewed revision; the gateway generation belongs only to the dispatch permit.
The permit rechecks the acknowledgement and exact position at admission and before send.
Backend `route.generation` and `revisionHeader` retain their separate instance contract.
Compare every field of the installed route with the issued permit after a
refresh. Reordering the same fields does not replace an instance. Keep the
existing byte format for the separate digest stored with an approval.

Tests use real NATS, PostgreSQL and the pinned gateway with the recording fixture upstream.
They cover carried generations, stale/spoofed/missing/repeated constants, rejected reloads,
withdrawal, changes during admission, consumed permits and a restarted decision service.
Restoration checks refuse the unsupported conversations `--verify` command, then run
its supported offline rebuild and audit verification without new events or upstream calls.
Conversations verification remains unsupported by the existing CLI. Existing authority tests remain unchanged.

Part b adds `tool.dispatch_started` after `mcp.dispatch_admitted` for intent-backed
publications only. Its fixed id is `<requestId>:tool-dispatch-started` on
`decision-<requestId>`. One conditional append requires the decision to remain the
latest event. An earlier outcome or any failed or uncertain save refuses the call.
The [issuer](src/mcp-dispatch.ts) owns the pending permits and signing key.
The [receiver](../../tools/mcp/dispatch/src/mcp-dispatch-request.ts) asks it to spend the token
synchronously on a recognised tool path, before reading the body. Two
sockets using the same issuer compete for the same permit. A slow upload
cannot reserve a second attempt.
After reading, require the original digest, current access and unexpired
permit. Use [the exact byte reader](../decision-request/README.robot.md)
to reject an added byte order mark before comparing the digest.
A restart cannot restore a spent or unused permit.
Before saving the start, dispatch checks the gateway position, the exact MCP admission
position and then the gateway position again. This catches a newer saved generation
while the MCP read waits, even when it carries the server unchanged. Such a refusal saves
no start. After saving, dispatch rechecks access and repeats these position checks.
A changed position refuses, including another intervening admission. Local
acknowledgement, route and deadline checks follow the last await, immediately before send.
The last exact gateway-position read is the ordering boundary. A newer generation visible
at that read refuses the call. A generation saved after that read is not live yet: the
gateway still runs the acknowledged generation. A call that passed every check may send
once on that acknowledged generation. No extra read or lock extends this boundary.
A refusal after a confirmed start saves `tool.dispatch_recorded` on the same decision
stream with `outcome: not_dispatched` and `evidence: dispatch_refused`, before replying.
The existing outcome writer keeps any already saved outcome and uses one conditional
append. A failed outcome save still refuses the call; it never restores the spent permit.
A lost or throwing start-save reply also refuses the call. The outcome writer closes
that start only if the saved history ends with its exact event id and type. An absent
start or unavailable history cannot be treated as a confirmed save.
`tool.dispatch_recorded` remains the last outcome row for approval retry verification.
The new evidence value does not enable an approval retry; existing retry checks still
require `connection_refused`. Reusing the original permit always refuses.

Tests hold the saved start reply while asserting zero upstream requests, lose that reply,
withdraw publication or revoke access immediately after saving, and repeat a permit both
in sequence and concurrently. They verify the saved gateway fields and later outcome order.
Barriers save a carried generation during the MCP read both before and after the start.
Both send nothing; the earlier refusal also saves no start, and the later one saves a
not-sent outcome. A barrier on the final gateway read verifies that a save visible to
that read refuses with zero upstream requests, while a later save sends exactly once
on the acknowledged generation. Both cases refuse a retry of the same permit.
Other checks cover a real
competing outcome before the decision read or conditional append, expiry during the last
MCP read, and each generated constant on a legacy publication.
Row 5 still supplies the guarded destination; production routes remain empty. Fresh-install journey: SKIP.

## Saved reload approval cancellation (Part of #48)

Every new `mcp.server_published` intent advances that server's `policyRevision` at
its conditional append. The existing approval reader then cancels waiting and unused
approvals, including ones first read after successful restoration. Consumed approvals
keep their saved outcome. Command retries recover the original intent without another
append. The existing gateway preparation assigns the generation; no second route or
integration-specific handling is added.

`publicationRevision` records this invalidation position separately from `reviewRevision`,
which still identifies the exact reviewed tools. Preparation and receipts accept that
review only while no later policy change invalidates it. A replacement of a callable
publication raises the saved drift hold. The watch keeps its local hold until the existing
live acknowledgement restores the exact current publication. A failed or obsolete delivery
cannot undo the invalidation. A new generation carrying another server's unchanged member
writes no intent on that server and preserves its revision and approvals.

Tests use the recording upstream and real gateway delivery. They cover waiting, approved,
unread and consumed approvals, unchanged carried entries for Odoo and memory reloads,
restart, replay, and publication during the final awaited watch read. Tool descriptions
remain inside catalogue evidence; refusal replies and approval records contain no description.
Initial publication activation and in-process route replacement remain separate work under #45. Fresh-install qualification: NOT RUN.

## Saved approval dates and cancellation reasons

The [approval API](../../../docs/api/approvals.md) defines the optional UTC fields,
first-use retention and dated permit list. Dates come from approval event envelopes,
not read tables or the read clock. The read fold converts saved offset dates to UTC
before returning them to the browser. `approval.cancelled` has its own strict schema
with an optional `cancelReason`; old events still parse without one. Expiry uses
`approval.expired` and has no cancellation reason. Reads preserve unknown outcomes.

`apps/server/test/tools/approvals/decisions/approvals.test.ts` checks access, restart and audit replay.
The suites in `apps/server/test/tools/approvals/decisions` check retry evidence,
UTC dates and recorded cancellation reasons, including older cancellations.
The reader recognises direct requester/assistant tool-grant revocations only.
Other access refusals do not invent cancellation evidence. A missing turn and
clock-only catalogue expiry still cancel without a reason. UI, native consent,
retry delivery and fresh-install qualification remain outside this change.

## Hosted image check requests

The [private image worker](../../../infra/clamav/image-worker.mjs) uses
`@opencrane/tools-hosted-admission/reader` to load the current attempt.
It sends the signature, licence and vulnerability results to the
[admission writer](../../../apps/ops/src/dispatcher/images/image-admission-writer.ts).

`readHostedImageScanAttempt` reads the current `mcp` stream through the existing
admission fold. It returns the exact silo, server, attempt, platform and image
digest only while that attempt is checking and has no saved result. It does not
call the scanner, write an event or turn a partial scan into admission. The
private image walk consumes this value separately from supplied image bytes.
The private worker has a checked event adapter. A production scheduler, image
source and independent signature, vulnerability and licence check composition
remain disconnected.

`requestHostedCheck` reuses saveToolCommand for current admin access and one conditional
append. The helper reuses already-read history and supplies an access check to the
event store for each publish attempt. Request data binds the registration position,
expected stream position,
digest, platform and next attempt. Recovery compares the saved event and actor too.
The admission fold accepts ordered human requests only after failed or expired checks.
Unavailable evidence takes precedence over failure. A replaced registration is refused.
The private result writer keeps its models identity checks and accepts only the current
attempt. The first matching result per attempt is retained; replay starts no work.
Evidence storage, leases and evidence GET remain for P3-6 PR 4d.

## Published remote HTTPS calls (Part of #45)

[Isolation](../../isolation/network/https/src/remote-https.ts) checks DNS and sends the
HTTPS request to a checked address. Discovery and account sign-in share that client.
Only discovery maps HTTP 401 and 403 to `discovery_sign_in` and `discovery_denied`
respectively. Other calls keep their existing refusal reasons.
Explicit operator and memory routes retain their existing contract. With no operator
route, a published remote server in account mode `none` uses only its saved locator.
Its reviewed `discoverResult` must declare
`capabilities.experimental["io.opencrane/expectedRevision"]`; otherwise it refuses
before DNS. This declaration promises atomic refusal of a mismatched
`x-opencrane-mcp-revision` before running a tool. Unsupported servers stay unavailable.
Remote calls require both dated saved evidence and the running catalogue watch at
admission and immediately before sending. A hold raised after a permit or saved start
refuses the send without opening an upstream connection. Authenticated adapter outcomes
and unknown-result handling remain unchanged. The watch reconciles a bounded list of
server ids; removal aborts active capture and retains any unresolved local drift hold.
Each capture compares the latest remote revision declaration with the saved one before
renewing dates. A withdrawn or changed declaration saves the latest discovery as a changed
catalogue, even with identical tool hashes. The hold starts before saving that event.
`mcpCatalogueWatch` accepts an optional `timeoutMs`. It defaults to 30000 ms,
as before, and bounds both the abort timer and event-store read deadline. It must
be a positive integer no larger than 2147483647. Production callers omit it; the
stalled-capture dispatch tests pass 500 ms. Failed-check saving keeps its separate
two-second deadline. Approval invalidation, retry delays and expiry rules are unchanged.

Short positive TTLs are checked after one quarter of their lifetime. Longer TTLs keep the
30-second refresh margin and the inventory's 300000 ms cap. Zero TTL remains refused.

DNS takes at most one second and no longer than the remaining permit/access lifetime,
before admission or start saving. Every answer must be public. TLS uses the checked
address, saved hostname, certificate verification and no shared agent. The existing
last gateway-position read still determines send ordering. Bytes are unchanged.
Only Host, Content-Type, Accept, Content-Length, MCP version/method/name and the reviewed
schema digest leave the process. Replies must be HTTP 200 JSON, at most 1 MiB and without
an MCP session; only Content-Type is forwarded. Errors return fixed 502/504 responses.
The whole HTTPS exchange has a 30-second deadline and never retries or follows redirects.
[Dispatch evidence](../../tools/mcp/dispatch/src/mcp-dispatch-request.ts) distinguishes a confirmed response,
a refusal before sending and an uncertain result. Remote starts carry `adapter: remote_https`.
Only the consumed permit's private callback
can save `adapter_response_received`, `adapter_transport_uncertain` or
`adapter_dispatch_refused`. The last requires a confirmed start and a refusal before
opening a connection. It allows the requester to record `approval.retry_requested`
once; the next successful call cannot reuse that proof. No money is held for these
zero-cost calls. The recorder checks
the silo, decision id, start id, connection, generation, record digest and review revision
against saved history. It uses the existing outcome id and conditional append, then reads
back a lost save reply. It never repeats the remote call. No public observation route exists.
Generic gateway evidence cannot settle a marked remote start, even when it arrives first.
Operator and memory observations keep their existing behaviour.

A complete UTF-8 JSON-RPC response with the matching id and a result or error object proves
`responded`, not tool success. Duplicate keys and malformed replies remain unknown, as do
resets, redirects, timeouts and TLS failures. The callback must confirm its evidence before
returning a checked reply; an unconfirmed save returns an empty 503. Request/reply bytes,
credentials and addresses never enter this evidence. Missing observations after a crash
remain unknown; replay never sends. A lost start reply also stays unknown. Crash
reconciliation remains separate work. Fresh-install qualification: NOT RUN.

`mcp-dispatch.test.ts` uses the recording TLS server, real gateway, NATS and PostgreSQL.
It checks exact bindings, lost saves, store outages, changed history, forged external
observations, earlier/later gateway evidence and restart without another send.
Direct recorder tests seed a saved start without sending a request. They check that
identical callbacks add nothing, foreign silos are refused, a later response cannot
confirm a saved unknown outcome, and conflicting saved evidence is refused after a
lost save reply. Each checks unchanged history and no upstream request. Removing
each corresponding guard makes its test fail.

## Declared tool evidence for mode changes

[Catalogue modes](../../events/tools/catalogue/src/modes.ts) check the tool name
and selected mode on both administrator and member commands.
`setToolPolicy` requires both explicit zero cost and saved approval details for Allow
and Ask. It cannot fill missing declarations. Exact review uses the same requirement
in `reviewedToolChoices`; the projection checks it again when applying mode events.
History still loads before the two-second authority check. No access streams changed.

## Tool permissions immediately before sending

Ordinary MCP permits call `currentAuthority` again during dispatch, including after
`tool.dispatch_started` is saved. This queries current IAM permissions and their
applied event receipts. It reuses the conversation history loaded before admission
and the original two-second deadline; it reads only the small access streams.
The existing activity check still catches later turn stops and access changes.

`apps/server/test/tools/integrations/integration-access-gateway.test.ts` proves the published HTTPS
path. Pausing OpenFGA after a saved start previously returned 200 and sent the call.
The regression requires refusal with no new upstream connection or bytes, alongside
a successful control, separate admission evidence and fresh-call refusal. The same
matrix covers product grant and group commands while IAM application is paused.
Fresh-install qualification is NOT RUN.

## Exact saved tool-mode receipts (P4-27 PR 7a; Part of #109)

`readToolModeChange` loads only the requested MCP stream, with a ten-second read
limit, then checks current Owner/Admin access once, including after a failed read.
It uses no write authority fence. A receipt requires the exact silo, stream, event
id, change id, `mcp.tool_mode_set` type, server source and authenticated human actor.
The saved `setBy` must agree. Other actors and operations return Unknown.
The helper selects safe saved fields explicitly; it never copies the event payload.

`setToolPolicy` reads the saved event after append or exact retry and returns the
same receipt. Retry checks also compare the original write position, found from the
preceding stream event. Later mode choices or catalogue changes do not replace that receipt.
The GET reports current policy availability separately and never grants requester
or assistant access. It makes no provider request, discovers nothing and appends
nothing. Replay retains the original event reference, time and sequence.
Other integration commands and fresh-install qualification remain outside this part.

`readApproval` reuses `readComputerControl`. Only a verified control with the exact
assistant and affected turn can cancel. Computer identity before the approval request
supplies its computer id and generation, including older resume records without a new
generation. A newer replacement cannot cancel consent from a different generation.
The existing conditional append and readback save one `approval.cancelled` with
`cancelReason: takeover`. Concurrent readers and a racing decision reload the saved
result. Used consent retains dispatch evidence and cannot retry during matching control.
History loads do not add conversation or computer streams to access watches.

`readApproval` accepts `deferInvalidation` for HTTP commands. It returns the saved
state plus a prepared `invalidation` event without appending. After the server has
checked ownership and write authority, `decideApproval` confirms access and saves
that event with the checked sequence and deadline. A refused command saves nothing.
The command never reloads full conversation history inside that short check.

## Recovery after a catalogue check fails

The watch waits for a real read before recording a startup result. If saved evidence
has already expired, it records that failure after capture and before reopening calls.
If a successful unchanged capture loses its conditional append to another command,
the watch checks the latest saved catalogue identity, schema and revision declaration.
It keeps the review only while the earlier saved evidence remains fresh. It uses the
saved dates for local freshness and makes no second append attempt. Changed tools and
expired evidence still end old approvals. Write errors still save a failed check and
hold calls.
Failed checks clear `expiresAt` and advance `policyRevision`. They keep publication,
its acknowledgement and any existing drift hold. An unchanged check renews dates only.
This restores availability for an unchanged acknowledged publication, while old approvals
stay cancelled. A genuine change clears the receipt and keeps every tool held for review.
The live gateway acknowledgement is still required for every published call.
A gateway restart renews the member receipt after its exact live observation. Status
then reports Ready for the new process, before and after catalogue replay.

`mcp-dispatch.test.ts` checks watch replacement, failed capture recovery, refused changed
tools and PostgreSQL replay with real NATS, PostgreSQL, OpenFGA and agentgateway fixtures.
`mcp-catalogue-publication.test.ts` uses real NATS and controlled capture and append
barriers to check concurrent publication, one append attempt, saved expiry despite a
later-dated capture, changed or replaced tools and failed writes. Discoveries with
identical tools but a changed connection, account mode or revision declaration keep
the watch closed and make gateway preparation refuse the obsolete publication.

## Approval reply evidence

The [approval record reader](../../tools/approval-record/src/approval-record.ts) checks `approval.decided`
with the [saved decision schema](../../events/tools/approvals/src/approval-decision.ts).
The decision records a member’s choice independently of a later tool reply.

`readApproval` reads the last dispatch for the last consumed permit using the existing
read deadline. `toolReplied` is true only for `adapter_response_received` with the
same approval and request id. It remains false for transport-only, absent or mismatched
evidence. `outcome_unknown` and the existing `canRetry` checks are unchanged.
No extra history read or event write is added.

## Original saved tool reviews (P4-27 PR 7b; Part of #109)

`readToolModeChange` also recognises exactly `mcp.server_reviewed`. It keeps the
same ten-second history deadline and final current Owner/Admin check, including
when loading fails. The original human principal, server source, silo, stream,
event id, command id and `reviewedBy` must all match. Another admin gets Unknown.

The review receipt explicitly selects `changeRef`, `eventId`, `recordedAt`,
`sequence`, `serverId`, `connectionId`, `catalogueDigest`, `policyRevision`,
`reviewRevision` and `reviewedBy`. `reviewRevision` is the saved event's real
sequence, which need not follow the previous server event by one. It copies no
tool list, definition or review description. No event fields were added.

`reviewToolPolicy` rereads the actual saved event after append or exact retry.
It checks the operation, full payload and original expected stream position before
returning the same receipt. Later reviews and broker deduplication expiry do not
replace the first save. Current availability stays separate; the receipt does not
confirm catalogue validity, publication or gateway acknowledgement. Publication
and lifecycle receipt recovery remain outside this change.

## Original saved tool publications (P4-27 PR 7c; Part of #109)

`readToolModeChange` also recognises exactly `mcp.server_published` with the full
publication intent schema. Legacy publication records cannot confirm a command.
The silo, server stream, event id, command id, trusted source, human principal and
`publishedBy` must agree. The payload's command id must match too. Conflicting
records with the same event or command reference cannot confirm a receipt.

The receipt selects only `changeRef`, `eventId`, `recordedAt`, `sequence`, `serverId`,
`reviewRevision`, `fragmentDigest` and `publishedBy`. Time and sequence come from
that original stored event. The review revision and digest come from its payload.
Later withdrawal, discovery, review or publication cannot replace those facts.
The existing separate availability object still grants no person or assistant access.
A saved intent does not confirm gateway acknowledgement or current availability.

`publishToolPolicy` uses the same saved-event verification as review and mode writes.
After append or exact retry, it rereads the stored event within ten seconds and checks
its identity, full payload and original preceding stream position. A changed actor,
payload or original expected position conflicts, including beyond broker deduplication.
Reads retain the ten-second history limit and one final current Owner/Admin check,
including after failed loading. No read uses a write authority fence.
Lifecycle receipts, screens and fresh-install qualification remain later work.

## Approval retry after an unsent refusal

[The status reader](../../tools/approvals/src/original-call-status.ts)
reads the original approval, each used permit's decision
and dispatch record, and the computer's turn state. It never appends. A matching
models decision and dispatch record must name the same silo, approval, logical
request, permit, conversation, turn and server. Only `connection_refused` and
`adapter_dispatch_refused` prove non-dispatch. A live original turn and a matching
retained-call signal expiring within five seconds are also required for `eligible`.
Missing records and mismatched observations return `unknown`. An ended turn,
computer loss, replacement ready record or expired approval returns `ended`.
The bridge signal is an optional read input; no production bridge supplies it yet.

HTTPS `mcp-dispatch.ts` saves a confirmed `tool.dispatch_started` before budget
admission. Both steps share refusal handling. Before opening the upstream connection,
a refusal can close that exact start with `tool.dispatch_recorded`, `not_dispatched`
and trusted `adapter_dispatch_refused` evidence. Decision, start, connection,
generation, record digest and review revision must still match.

The existing `approvals.ts` retry path checks requester, reviewed arguments, expiry,
turn, grants and current access. It saves an explicit replacement use; it never
reuses the consumed permit or resends automatically. Missing or uncertain starts,
missing observations, generic 403 replies and budget non-publication alone grant nothing.

Refusal evidence history, append and readback share one extra second solely for
recording proof. Sending keeps the original access deadline. Incomplete proof leaves
retry unavailable until recovered. Optional recorder deadlines preserve existing
callers; only finite deadlines enter append commands. Private diagnostics contain
fixed stage/reason labels, elapsed milliseconds and remaining access milliseconds.
They contain no exceptions, arguments or permits. No event or HTTP schema is added.

Each MCP request keeps one reader for the immutable authority rows at its original
access-check position. Initial admission and later dispatch checks use those same
rows. Every check still reads live IAM receipts and permissions, then checks later
access, turn and memory events. The reader belongs to one request; it stores no
permission result and does not survive into a retry. Failures remain failures.

A conditional approval-use conflict rereads the saved approval state within the
original deadline. The refused caller therefore sees `approval_outcome_unknown`
after another request consumes consent, rather than its stale `approval_approved`.
Neither that read nor a duplicate receipt can grant a send.

The HTTP tests synchronise both approval-use attempts after both read the restore.
Extra tests charge 300 ms to each full member-history read, while real fixture
services and timers continue running. They retain the original deadline and prove
that repeated reads cannot prevent the admitted request from sending once.

The HTTP tests cover both refusal races, missing/lost starts, incomplete evidence,
exact saved counts and zero held/settled cents for the free tool. Existing forged
proof, changed binding, lost reply, revocation and paid hold tests are retained.
The [receipt](../../../docs/process/budget-approval-retry/receipt.md) records own checks
and unresolved failures. Fresh-install qualification remains NOT RUN.

## Stored approval reviews

`readStoredApprovalReview` validates the JSON and review schema in saved approval
content. A malformed stored review refuses reads and decisions as unavailable;
it never becomes a browser input error. Review digests are still checked separately.

## Add-on request commands

`requestAddon` and `decideAddon` make one conditional append to one request
stream. They reuse `activeMember` and its two-second access check. Decisions
need current owner or admin rights. An added decision requires a current tool
review and checks that the tool stream has not moved before append. Each request
has one final decision. Neither command changes grants or tool settings.

## Related checks and settings

### ChatGPT account linking

[Client registration and renewal](../chatgpt/README.robot.md#chatgpt-account-linking).
The [plan client](../chatgpt/client/src/plan-client.ts) runs in Server.
Use it for account commands, checking offers and confirming one private message.
Only the private [models process](../chatgpt/account-routes/src/route.ts) handles stored grants.

### Offline personal plan admission

[Personal plan offers and admission](../chatgpt/README.robot.md#offline-personal-plan-admission).

### Grant memory budget and queue

[Grant counts, queue limits and measurements](../decisions/README.robot.md#grant-memory-budget-and-queue).

### Loaded memory before dispatch (P4-15 PR 2d; Part of #97)

[Access checks before sending a request](../decisions/README.robot.md#loaded-memory-before-dispatch-p4-15-pr-2d-part-of-97).

### Egress socket checks

[Checks before connecting to a destination](../decisions/README.robot.md#egress-socket-checks).

### Private egress admission (Part of #61)

[Private connection checks](../decisions/README.robot.md#private-egress-admission-part-of-61).

### Relay startup and revocation checks (Part of #61)

[Relay recovery and revocation](../decisions/README.robot.md#relay-startup-and-revocation-checks-part-of-61).

### Recorded draining before managed calls

[Draining and managed calls](../providers/README.robot.md#recorded-draining-before-managed-calls).

### Monthly budgets (P3-13)

[Monthly limits and reset dates](../../budgets/README.robot.md#monthly-budgets-p3-13).

### Scheduled connection scans (P3-8 PR 3f; Part of #49)

[Cleanup schedule and recovery](../../tools/accounts/README.robot.md#scheduled-connection-scans).

### Personal tool renewal

[PreparePersonalOAuth](../../tools/credentials/selection/src/selection.types.ts) takes the member id and the tool
server id. It returns a promise with no credential or access decision. The caller
must still check the selected profile and permission to use the tool.

### OAuth account checks

The [operator settings](../../tools/credentials/oauth/src/oauth-configuration.ts) are shared by personal
and company selection. `oauthConfigurationDigest` covers the entire checked
configuration, including the identity verifier. A mismatch prevents reuse
of the earlier sign-in request.

[Tools](../../tools/accounts/README.robot.md#oauth-callback) imports the
[endpoint digest](../../tools/credentials/registration/src/server.ts), [scope format](../../tools/credentials/oauth/src/oauth-configuration.ts),
[saved tool policy](../../tools/credentials/oauth/src/oauth-policy.ts) and [renewal time](../../tools/credentials/oauth/src/oauth-refresh-fold.ts)
from Tool credentials. [Tools](../../tools/accounts/README.robot.md#preparing-a-private-sign-in-request)
checks which permissions to request and where to return the browser.
It also owns the request and session schemas, transport and identity verification.
The shared checks cannot start a session or read a saved token.

[Tools](../../tools/accounts/oauth/retention/src/oauth-access-expiry.ts)
uses the saved generation and expiry to identify a private access copy.
[Connection maintenance](../../tools/accounts/maintenance/src/connection-reconciliation.ts)
checks and removes expired copies.

### Account commands

[Tools](../../tools/accounts/README.robot.md#saving-a-personal-key) checks access
during a personal key save. [Connection checks](../../tools/credentials/bearer/src/bearer-connections.ts)
read the published registration for the requested connection. The
[identity review](../../tools/credentials/registration/src/identity.ts) identifies its free, read-only tool
and catalogue revision without accepting a key. Bind a checked subject to that
review before saving a connection. Settings editors use `oauthConfigurationDigest`.
Read the [saved generations](../../tools/credentials/history/README.robot.md)
through `@opencrane/tools-credentials-history/personal`.
Save a personal connection through the [profile writer](../../tools/credentials/profiles/README.robot.md#conditional-write).
It confirms the recorded event before returning the change reference.
Import `@opencrane/tools-credentials-consent` when reading the saved assistant
list or releasing a key. The [consent rules](../../tools/credentials/consent/README.robot.md)
preserve the original owner's access when an older selection has no list.

### Admin personal profile metadata

[Tools](../../tools/accounts/README.robot.md#admin-personal-profile-metadata) reads
the profile and checks the administrator. The [shared account checks](src/README.robot.md#shared-account-checks)
also serve the commands in Models.
