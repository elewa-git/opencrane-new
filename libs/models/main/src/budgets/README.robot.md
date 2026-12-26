# Spending contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../../README.robot.md) for related topics and [test setup](../../README.robot.md#run-and-test).

- For a new call, check [budget writes](#budget-writes) and [monthly limits](#monthly-budgets-p3-13).
- For work stopped by a limit, check [the saved stop](#reading-a-saved-turn-stop).
- After an interruption, check [writer recovery](#budget-writer-recovery)
  and [the resolution history](#resolution-history-and-access).

## Native child spending checks (P4-11 PR 2f; Part of #93)

`requireDescendantAllowance` reuses the budget event summary. Admission and native
calls must match the saved root id, root turn/thread, requester, conversation,
assistant, computer generation and paying group. A saved root stop refuses them.
Spending history loads before the short access check; later confirmations read
only new events. No conversation stream is added to the authority check.

`reserveNativeCall` is an internal operation with no HTTP route or production caller.
Its inputs are already verified computer/turn claims and the raw request body.
It repeats the access checks used by the HTTP refusal path. The actor verifies
the original turn and thread alongside the child identity. The same reported
charge counts once against the shared run allowance and each applicable scope.
The child receives no separate allowance.

Tests use one budget writer, NATS, PostgreSQL and OpenFGA. They cover concurrent
calls, late and duplicate usage, blocked retries, separate roots and replay.

Scope is PARTIAL: this is the saved allowance and internal capacity part of row 2.
Token minting, authenticated bridge evidence and execution remain deferred.
Internal request-cost, recovery and root dispatch checks are described below.
Both multi_agent settings and native credential issuance remain off.
Fresh-install qualification: NOT RUN.

## Budget writes

Native calls pass through `native-call-check.ts` before conversation activity for an
ordinary turn, request body reads, policy, approval, budget checks, holds or dispatch.
Private and shared native chains have the requester followed by one or two saved delegation ids.
Every signed turn claim and the authenticated computer identity must match the saved
admission. The selected model must also belong to its recorded scope. Both records
and parent records load within the decision's original two-second deadline, before
any authority check. The shared admission helpers check root and parent bindings.
Root Stop, completion, closure and computer changes refuse; unrelated activity does not.
A matching call ends with `NativeDelegationDisabled`; `decisionError` exposes
its fixed message. Access errors contain no ids. No new watched stream is added.

[`descendantAccess`](../admission/descendant-admission.ts) supplies the same access checks to
admission and native calls. It checks current requester and assistant permissions on
the saved model, applied grant receipts, shared participation and the saved payer's
team membership. The call supplies the original decision start and deadline to every
store read and the two-second authority check. Histories load before that check;
confirmation reads only later activity. No additional stream is watched.
Shared calls require the saved shared-only class. Parent leave/rejoin cannot restore
an inherited child join; a new explicit child join can. The personal-assistant test
uses a team payer saved only on the turn records, so another team cannot substitute.
`test/native-call-access.test.ts` proves both depths reach the disabled refusal on the
model, MCP and memory routes, then refuse stale revocations and lost participation or
payer membership. Invalid JSON and observed reads prove these checks precede body,
policy and approval handling. Budget positions, holds and dispatches stay unchanged.
Native admission and calls now require the saved allowance described above.
Minting, bridge work and Stop execution remain separate.
`test/native-call-check.test.ts` uses admissions made by `admitDescendant`, real fixtures,
individual changed claims, unavailable reads and exact final refusals on model, MCP
and memory decision routes. Native credentials remain disabled. Live qualification: NOT RUN.
The delegation records themselves grant no spending authority.
`test/delegation.test.ts` checks legacy and native refusals through the real gateway,
with zero upstream calls and zero reservations.

[`BudgetActor`](actor.ts) replays every budget event before writing. Its appends opt into the
event store's `historyChecked` mode, using the last applied sequence. Ordinary
commands use fresh UUIDs. Configure checks its caller's command id against the
history before appending. A lost reply is found after the original position;
another writer's event causes a conflict and disables the old actor.
`test/actor.test.ts` checks reservation reads on 500 events, configure repeats
and the old actor stopping without holding money.

## Recovery after store outages

Model sends and provider checks use `BudgetActor.admitDispatch`. It saves one
`budget.call_dispatch_admitted` after checking stops, reported usage, the call binding
and current access. Admission does not charge the call.
The [event contract](../../../../../docs/architecture/events.md#budgets-single-writer-actor-per-silo) lists its fields.
Reachability checks need no hold. Managed model calls remain disabled.
Tool and memory sends use this same gate, with `model: mcp-zero-cost` and no hold.

A retry of a provider check never sends it again. It returns the original receipt
without writing while the first check may still be running. Recovery can finish
an attempt only after its reservation is older than the 15-second gateway timeout
plus a five-second margin. Without a reservation, the original request must be
older than that same limit. Where a saved spending refusal matches the
undispatched attempt, verification reports `budget_refused`. A gateway error
alone does not prove a refusal. Missing evidence stays open for review.
The successful append permits one gateway send; duplicates return no permission.
The pinned routes have no send retry policy. A lost append reply stops the actor
until its state can be recovered. New calls carry `dispatchGate: 1`.
The actor closes a call at zero only with proof it was never sent or that it
was rejected without usage. Otherwise it saves `budget.reservation_expired`
before recording uncertainty. The same ID cannot be sent again, even after
restart with an earlier clock. Late reports still settle the original call.

When an allowed call reports an unknown result after a zero-cent release,
`uncertain()` saves `budget.settled` with `settledCents: 0` and `outcome: unknown`.
This reopens review at zero until a receipt arrives. Repeated reports are
idempotent. Without an allow decision, a report raises `effect_without_permit`.

`test/dispatch.test.ts` uses real NATS and the pinned gateway with a recording
upstream. It checks both sides of the stop boundary, lost replies, duplicate ids,
replay and both expiry orderings. Legacy expiry tests assert zero upstream
requests and refusal after replay with an earlier clock. Separate tests cover
unknown holds, each duplicate key, capacity without a saved stop and revoked access
before recording exhaustion. `test/hold-leadership.test.ts` checks stale writers
and admission queued behind expiry. `test/actor.test.ts` keeps legacy holds and
later evidence conservative. `test/hold-recovery.test.ts` covers store outages;
`apps/server/test/models/providers/verification/admission.test.ts` checks the provider path and expiry before
admission. These tests send no paid model request.

Phase 2 #29 and Phase 3 #54. The decision process verifies the lifecycle computer and
thread-bound turn tokens; agentgateway v1.5.0 enforces its answer and sends
Responses requests to OpenAI. Reuses S0.2's ext_authz/header allowlist and
S0.1c's native streamed usage fields and checksum-verified binary fetcher.
Before switch-on, startup uses `backendAuth.key.file` to read `.keys/.openai-key` inside
agentgateway, never the server or computer.

### Managed gateway proof, part of #104

`startGateway({ managedCalls: true, ... })` makes `/v1/responses` ask
`/authorize/models/managed`. The shared `gatewayConfig` builder supplies this
route; the default remains `/authorize` with the deployment key file.
The optional route omits `backendAuth`. It takes `x-provider-key` only from the
decision reply into private extAuthz metadata and builds upstream `authorization`
from that value. It also takes `x-reservation-id` for native usage reporting.
Caller headers cannot supply that metadata. The key is not copied into client
responses or the usage file. The route needs no static key file.

`test/managed-gateway.test.ts` uses the pinned v1.5.0 AI backend, a recording
upstream and a scripted decision reply. Its fixture starts real NATS, PostgreSQL
and OpenFGA. It checks two different keys, token counts, caller header isolation,
provider errors, decision refusals and absence of key values from gateway logs,
events and responses. This is a gateway test, not proof of managed admission.

PR 5b adds `/authorize/models/managed`. It requires switch-on and signed claims
matching the recorded turn. `decision-provider` keeps at most 64 exact-provider
summaries, each holding only the latest configuration and verification facts.
It checks the same-silo OpenAI connection, saved-key command and enabled model,
recomputes the custody reference and reads the key before the disconnect guard.
Managed history reads have their own ten-second limit. After history is loaded,
access checks start a fresh two-second limit, shared by custody reads and rechecks.
Only the small access streams are watched. Activity rechecks start at the position
captured before history, so changes during loading still refuse the call.
Model removal refuses; verification, rotation and binding changes do not.
A disconnected client is refused before money is held.

The actor validates the reservation before either switch-on guard. Only complete
managed calls with a request id, generation, dispatch gate and access callback
can reserve after switch-on. A switch-on conflict repeats that callback; another
budget writer still stops this actor. Refusal before send permission releases at
zero. Later usage keeps the saved payer and tariff, with once-only settlement.

Own checks and remaining qualification are recorded in the PR. Tests cover real
switch-on, restart without custody reads or new holds, model-selection races,
cold and warmed 5,000-event provider histories, shared custody and concurrent credentials.
The cold-history test calls the decision HTTP endpoint and delivers 5,000 saved
events to an empty decision summary after a controlled delay beyond two seconds. It also checks the fixed refusal and zero money held after the history
limit, and refusal when access changes after history. The gateway still stops waiting
after two seconds; these tests do not claim a cold call through that gateway succeeds.
The models process now selects this mode from recorded switch-on and refuses a
leftover fallback file setting. `startGateway` needs no key file in managed mode;
legacy configuration requires one. `GatewayRenderSettings.managedCalls` preserves
the mode through worker reloads. Dev-stack custody wiring remains for PR 5d.
No stack or paid provider call proves this route yet.

- `BudgetActor` loads the NATS budget stream and serialises reserve/settle
  commands. Each command does one conditional append. [Budget](../../../../../apps/budget/src/main.ts)
  uses the existing PostgreSQL session lease adapter to elect one actor;
  an append on acquisition excludes the previous writer. Unknown append outcomes
  block money decisions until recovery resolves them. SQL holds no budget rules or authoritative state.
- [Budget state](../../../../budgets/replay/src/state.ts) applies the saved changes to holds, limits and charges.
  `applyBudget` is shared by the live writer and replay.
- Defaults are **2,000 cents/day and 20,000 cents/month**, UTC.
  Each confirmed charge belongs to its call date. Unreported calls cost
  nothing against either limit while their status is unresolved.
- Owner decision, 2 October 2026: allow all eleven requested models and keep
  optimising; choosing the right tool matters more than cost. The registry in
  [Model pricing](../../../pricing/src/pricing.ts) covers Astra, 6.1 Sol, 6 Luna, 6 Sol,
  5.6 Sol/Terra/Luna, 5.5/5.5 Pro and 5.4/5.4 Pro. `gpt-5-nano` and
  `gpt-5-mini` are retired and refused for new calls. Their original price rows
  remain available to settle pending reservations at the recorded tariff.
  Standard rates are pinned from
  [OpenAI pricing](https://developers.openai.com/api/docs/pricing), checked
  2 October 2026, at the existing planning FX of EUR 95/100 USD. Prices are
  integer euro cents per billion tokens, preserving fractional USD-cent rates.
  BigInt arithmetic retains fractional costs across calls.
  Short context is **at most 272,000 input tokens**; above that, the whole
  request uses long-context input, cache and output rates. Settlement uses
  total input to choose the tier, then charges reported cached input and cache
  writes at their separate rates. Unsupported cache usage fails closed.
  This is a planning tariff, not invoice reconciliation or live FX conversion.
- `src/selection/routing.ts` holds the task table and one selection function, following
  [OpenAI model guidance](https://developers.openai.com/api/docs/guides/model-selection).
  Chat turns use **gpt-6.1-sol**. Ambiguous problems, deep analysis and ambitious
  deliverables use **gpt-6-astra**. Scoped tasks, triage, frequent automations,
  conversation titles, upload classification and summaries use **gpt-6-luna**.
  The bridge accepts an explicit task kind (default `chat_turn`) and selects
  the model on every turn, including resumed threads. It never guesses task
  difficulty from message text. Refine the rows using measured success, latency
  and spend; there is no learned router. Automation execution is still future work.
- `BudgetActor.beginCall` checks previously settled spending and creates a
  one-use call ID. `budget.reserved` carries zero cents. Its original identity
  binds usage to the payer, model, tariff, turn and optional root. Check again
  before dispatch. Concurrent calls can finish above the limit. The next paid
  attempt is refused when usage reaches the limit.
  `settlement-amount.ts` reconciles receipts for the same ID and keeps the
  largest verified charge once. Each saved observation must match the permit,
  computer, model and tariff. Its cost must agree with the reported tokens.
  An invalid observation leaves the outcome under review without setting the
  charge or blocking a valid receipt or human resolution.
  For a positive model charge, `budget.settled`
  carries the [usage fields](../../../../events/models/usage/README.robot.md)
  from the matching receipt. Replay
  checks the price table against the reservation and the rounded amount against
  `settledCents`. Earlier records and manual settlements without counts keep their
  whole-cent value. Compare exact totals with the limits and round once for display.
  Only inline text and local function/custom calls are accepted. Media, hosted tools,
  stored history, background requests, multiple completions and premium tiers
  fail closed. The caller supplies `stream: true` and `max_output_tokens` from
  16 (the [API minimum](https://developers.openai.com/api/reference/java/resources/beta/subresources/responses/methods/create))
  to 2,000. Codex function/custom call history, string or text-block custom results, tool-result IDs, reasoning
  continuations and assistant message phases are preserved; unknown fields remain refused. The gateway fixes the
  service tier to standard pricing.
- IAM uses current requester ∩ assistant resource grants in live OpenFGA.
  The claimed computer generation, ready state, conversation and active turn
  are read from events on every call. JWTs are ES256, with strict expiry;
  turn claims include `thread` matching the actual Codex `session-id`, signed `conversation`, `requester`, `task` and allowed `model` and the current
  `computerTokenId`, with at most 120 seconds between `iat` and `exp`.
  The server chooses the allowed model from the task-routing table; admission
  refuses a different request model before reserving or reaching the provider.
  Both use `libs/auth` and the configured `TOKEN_ISSUER`; the gateway verifies
  the same public keys. Computer tokens include the claim generation, and
  only a matching Ready event permits model admission. Ordinary turns carry only the
  requester in their delegation chain. Native calls can carry two descendant ids,
  but still refuse after the saved-record checks described above.
- Only reservation ids, token counts and a fixed error outcome survive the gateway log filter.
  Observations are appended as `effect.observed`; the existing handler runtime
  checks the event and delivers `settle-budget` to Budget.
  The [handler](../../../../budgets/writer/src/settlement-handler.ts) forwards the non-empty permit id
  from a report or resolution with its event id. The [Budget receiver](../../../../budgets/writer/src/settlement.ts)
  checks the permit format at `/settle` and reads the recorded amount.
  A computer loss sends only its subject and event id to `/computer-lost`.
  A duplicate effect cannot charge twice. Observed provider rejections
  without usage settle at zero cents. Timeouts, lost connections and other
  missing outcomes produce `effect.uncertain` after three minutes. An
  unknown tariff leaves the outcome open for review. Other usage reports
  can still be processed. A paid refusal records `budget.exhausted`.
  All decisions use `decision.recorded` with a digest of the
  verified context when available; gateway JWT failures occur before ext_authz.
  The Agent Gateway `/maintenance/prepare` endpoint accepts a saved scope and night
  identifier. It returns only whether metadata preparation is available and
  grants no send permission. An eligible personal scope can allocate one root
  through this process's existing budget actor. The actor checks the 100-cent
  allowance and current global, group and assistant capacity in its serial queue.
  The saved scope result points to that root. Lost replies recover the same root;
  no preparation response permits a model or tool call.
- `budgets` is a PostgreSQL projection using the existing runner. The worker
  upgrades older projections to version 7 by replaying budget, call and effect rows before resuming.
  Rebuild online with `npm run replay -- budgets --verify`; a repair changes
  the generation and preserves the live table's reader grants.
  `GET /api/org/models` uses live owner/admin authorisation and returns models, prices, the task-routing table and context threshold,
  daily and monthly settled totals, zero reserved cents and both ceilings.
  Its `budget` field includes each configured group/assistant ceiling and totals.
  `readBudget(db, silo, store)` loads the saved budget state, then applies budget events
  after its saved position with the shared `applyBudget` function. It reads the new
  events within ten seconds and changes no stored state. A failed event read fails
  the request; it never returns the older amounts as current. The organisation
  totals endpoint supplies the event store so a stopped projection worker cannot
  freeze the card while the call list shows newer records. Callers that omit the
  store still receive the saved projection alone.

The budget summary still stores reservation history in one JSON projection row.
Call pages use separate indexed rows. Summary compaction remains later work; the
event stream remains the source of truth. Owners and admins can record evidence to
resolve an uncertain effect. Price administration remains future work.
A pending call can settle after expiry without being sent again.

## Monthly budgets (P3-13)

`memberBudgetSummary` calculates the Account card from existing `BudgetState`.
It selects the requester’s reservations in the current UTC month before using
`totals` for the overall and per-model amounts. The same usage rules apply to
member and admin views. Late charges belong to the original call month.
An assigned personal assistant inherits the installation’s monthly limit through
its default paying group. A configured assistant or paying-group ceiling can
reduce it. A person with neither an assistant nor an assigned group ceiling gets
null, not zero. Remaining
cents are the assigned limit less this requester’s reported use, clamped at
zero. The reset date is the first of the next UTC month. This read adds no event,
projection, permission, spending policy or dependency.

`BudgetActor.start(2000, 20000, 'personal-default')` seeds the installation's
explicit default paying group on a fresh stream. Existing streams keep their
recorded configuration; an Owner/Admin must configure a missing default before
new personal work can start. The server binds personal work at turn admission;
shared work must name its group in `conversation.created.payingGroupId`.
Decisions only use `computer.turn_started.payingGroupId`. Retries and descendant
calls retain it; changing the default affects newly admitted work only.

`configure` queues one `budget.ceiling_set` behind the same fence as reservations
and settlement. Each paid send checks global daily and monthly limits plus
any group and assistant monthly limits. The timer records the UTC month
boundary. Reads and admissions use the original UTC call timestamp.

Owner/Admin reads and writes `/api/org/models`; POST accepts `commandId`,
`expectedSequence`, `scope` and `ceilingCents`, plus `scopeId` for a group or
assistant. Global writes may set `dailyCeilingCents` and `defaultPayingGroupId`.
Amounts are non-negative safe integer EUR cents. Zero is a hard stop; scoped
ceilings are optional until configured. Conflicts return 409; refresh before
editing again. Origin is checked on writes. The server signs a 30-second command
capability bound to the exact JSON; `/budgets` verifies it and rechecks live
Owner/Admin and current membership after history and queue waiting, inside a
two-second authority fence immediately before the append. Never send a bare asserted member id to the decision process.
The screen at `/org/models` shows reported spending and available amounts and configures ceilings
at desktop and 390px. Phase 4 group administration remains separate.

Model multiplicity stays one, with a positive bounded output limit.
Unknown tariffs and provider tools with unreviewed prices are refused.
Reviewed non-metered MCP tools, including Odoo fixture calls, must explicitly
carry `costCents: 0` in discovery. Free checks and tools still require access.

## Resolution history and access

[Server](../../../../../apps/server/src/effects/routes.ts) owns the session,
origin check and request token. [Models](settlement/effect-access.ts) resolves
the member for the same silo, issuer and subject. Use `authoriseEffectRead`
for detail and receipt requests after the read settles, even on a failure.
Use `authoriseEffect` for the list with `write` set to false. For a resolution,
watch only the member stream after history has loaded. Verify the caller's
role, every membership receipt and current admin permission. Server also
checks that the member id still matches before saving.

`readEffectChange(store, silo, permitId, changeRef)` reads only `effect-<permitId>`
under its own ten-second deadline. It returns the exact saved `effect.resolved`
receipt, or undefined when that change reference is absent. Invalid or ambiguous
records and failed/expired reads throw. It checks the silo, subject, event type,
server source, human principal, matching resolver, permit and reservation.
The strict result contains only `changeRef`, `eventId`, `position`, `time`,
`resolvedBy`, `outcome` and integer `settledCents`. It excludes evidence references,
private call details and progress. The caller must check current access after loading,
including failure. It never reads budget history, appends or applies settlement.

`readEffect` also returns `resolutionReceipt`, using the same record checks as
`readEffectChange`. It is null when no resolution was saved. Exactly one resolution
must exist in the permit's effect stream, and its change reference must match only
that record. Duplicate resolutions, reused change references and invalid records
refuse the read. Existing detail fields stay unchanged. Receipt cents describe the
saved resolution; top-level cents and state describe current money. The detail read
uses its already loaded history and performs no additional stream read or write.
List results and `resolveEffect` writes are unchanged.

`resolveEffect` reads the reservation and effect events with one ten-second history
limit before starting its two-second member access check. The HTTP access callback
starts after history too, and is checked again immediately before the append.
Member removal during history or between the checks refuses the write. After the
member check starts, the command compares the budget stream's latest position with
the last position applied during history. If it changed, the command reads only
new events within the member check's deadline. It checks their silo, applies them
to the budget state and rebuilds the hold's status before making its decision.
A hold released during the first budget read returns `conflict` without saving a
resolution. An unchanged budget needs no second read.
Resolution still makes one conditional append to `effect-<permitId>` with the
caller's expected sequence; a concurrent resolution still conflicts. It never writes budget state.

`test/reconcile.test.ts` covers history ordering, removal immediately before saving,
access-check expiry and a concurrent effect write. `test/actor.test.ts` covers a
lost reservation reply followed by a successful reservation at the next position.

Known follow-up for a later #210 PR (M1): `readEffect`, `listEffects` and
`resolveEffect` still read the whole budget stream once. The ten-second history
limit can refuse these requests as the stream grows. A budget summary or an index
for each hold should replace that full read. This PR only catches up new events
after the initial read. A budget change between that catch-up and the append can
still race the decision within the two-second access limit, as before. Closing
that gap needs an append condition that also covers the budget stream.

`apps/server/test/budgets/administration/effects.test.ts` covers a hold released during the first
budget read and a saved admin role whose OpenFGA admin permission is denied. Both
refusals leave the effect stream without `effect.resolved`.

## Budget stop state (P3-14 PR 1, part of #55)

The actor and projection use the same [budget rules](../../../../budgets/replay/src/state.ts). Both use
[the reservation schemas](../../../../budgets/reservations/src/reservation.ts) to check the original call, its
provider choice and the reported usage. The reservation's paying group overrides
the copy in an older call. A receipt must name an existing reservation before
its charge is checked. The larger exact charge is kept even when a later
report changes the outcome.

`limits` keep relevant configuration
ids when values are repeated; `stops` keep ids, positions and all reasons.
`stoppedWork` keeps known conversation/turn ids and their first stop reference.

When reported spending reaches a limit, the next paid call records all
binding reasons in one exhaustion event. Other replies already in progress
can finish. An explicit zero ceiling or a reduction to the amount already
spent stops affected work immediately. A higher limit or a new UTC period
allows fresh work. Replaying old estimate-based refusals keeps the original
turn closed without reducing the balance for new work.

`beginCall` saves a newly refused conversation/turn under an existing stop with one
`budget.exhausted` append carrying `{ stopId, work }`. It uses the current expected
sequence and rechecks access before writing. It adds no history reads and creates
no new scope stop. Repeated refusals of a saved identity append nothing. The fold
requires that stop id to exist, keeps the first reference and restores it on replay.
`budgetStopId` returns that reference for saved work or the active stop for new work.

Refusal messages use the reasons under that stop reference. They name the silo's
daily or monthly cap, the paying group's cap or the assistant's cap. Several caps
appear only when those saved reasons apply to the refused work. A recovered limit
does not change the reason shown for an already stopped turn. The real-NATS tests
in `test/budget-stop-message.test.ts` check these messages and their saved reasons,
including zero ceilings, several causes, unrelated work and replay after recovery.

`reserve` and `admitDispatch` check stops in the actor queue. Admin summaries
include saved stops and known turns. Rebuild projections on upgrade.
The shared final gate covers models, tools, memory and provider verification checks.
Cancellation, queued messages and participant notices follow later.

`test/budget-stop.test.ts` proves isolation, lowered/zero ceilings, relevant
recovery, unchanged edits, settlement, rollover and replay with real NATS. It also
checks refusal persistence without reads, access rechecks, stale-writer conflicts,
both configuration/reservation orderings and the first assistant ceiling boundary.
`libs/events/budgets/main/test/budget-refusal.test.ts` checks the strict stop-reference shape.
`apps/server/test/budgets/administration/spending.test.ts` checks its PostgreSQL rebuild and admin read.

## Free tool calls and stopped renewals (P3-14 PR 3; Part of #55)

Every MCP send, including memory discovery, recall and remember, obtains
`budget.call_dispatch_admitted` through the existing actor queue. Only reviewed
zero-cost tools qualify for `model: mcp-zero-cost`; no reservation is created.
The one-use pass holds the decision id, body hash and recorded turn's payer,
requester, assistant and generation. The existing conditional tool-rule admission
still follows budget admission. Both must succeed before the sender writes upstream.
A budget stop before budget admission refuses the send. A later budget stop cannot
recall that permission. A user Stop or Block before tool-rule admission still refuses it.

Ask checks budget stops before opening or consuming an approval. Stop after
`approval.used` burns that approval and receives no budget send permission.
The saved computer turn's stream position also checks earlier applicable stops,
even after rollover or a ceiling increase. It comes from server admission, never
from the caller's token. Native descendant calls remain disabled.

Model calls pass that same original position to `reserve` and `admitDispatch`.
The actor checks it inside the reservation queue before issuing a permit. This also
refuses free turns that never attempted a call while their spending limit was stopped.
Renewing a token does not change the original position. A new turn started after
the limit rises can obtain its own hold and send permission.

`mcp-dispatch.test.ts` exercises refused free passes, untouched free turns and renewed
tokens through `/v1/responses`, using the real gateway and a recording upstream.
It also records budget admission before tool-rule admission and saves a user Stop
between them to prove that the call never reaches upstream.

`turnBudgetStop` uses the same budget fold for renewal. Its first history read runs
before the short membership check; later checks read only new budget events.
The personal-payer summary and both authority test limits remain unchanged.

## Root spending allowance (P4-8 PR 4, first part; #90 and #93)

`BudgetActor.setRootAllowance(binding, fresh?, deadline?)` checks existing spending
and records the run allowance. It derives rootId as SHA-256
of JSON `[silo, conversationId, turnId]`. Identical retries return the saved record.
When supplied, `fresh` runs inside the actor queue, before returning a saved root,
and immediately before the allocation append. Every event-store publish attempt repeats
the same callback, including transport retries after a switch-on conflict. The append
also receives the original absolute `performance.now()` deadline; retries never renew it.
The shared actor append passes its supplied access callback to the event store for other
checked budget writes too. Recovery and accounting writes without a caller access check
keep their existing rules.
`test/root-append-retry.test.ts` fails the first publish without saving it. It checks
that member removal or expiry prevents a later attempt from saving a root, both directly
and after a switch-on conflict. Deadline tests move the clock without waiting two seconds.
`beginCall` takes the optional rootId as its fourth argument. Rooted turns
must match every saved identity field. The saved root position replaces admittedAt.
`rootTotals` uses lifetime charges. A root with no remaining allowance refuses
further paid calls, including on replay. No estimate or security alert accompanies
a normal overrun. Previous explicit stops remain permanent.
Tests in `libs/models/main/test/root-budget.test.ts` use real NATS and PostgreSQL.
`BudgetActor.stopRoot(rootId, reason, subject, position)` accepts requester_stop,
turn_ended, access_revoked and routine_stop. It reads the source with `readEventAt` under a separate
ten-second deadline before queueing. Inside the queue it checks the saved root,
silo, event type, stream and relevant turn, computer and person ids. It records
sourceSubject, sourcePosition and sourceEventId. Invalid or unavailable evidence
returns the fixed `Root stop evidence refused` error and appends nothing.
The first saved stop is returned on valid retries, including a later different reason.
Only member Stop counts as requester evidence; the budget Stop form is refused.
Routine Stop reads and folds history only through the saved `routine.run_stop_requested`,
`routine.paused` or `routine.retired` event,
within that same ten-second deadline and before entering the actor queue. `foldRoutineHistory`
checks the source's occurrence, routine root, input, turn and revisions against its saved due.
It retains each completed run while reading history. A repeated completion must match that
original run before it is ignored, so it cannot replace or block Stop for the current run.
The due's conversation, turn, frozen owner, assistant and payer must match the budget root.
Owner pause and retirement evidence must come from the recorded current owner, name the occupied
run in `affectedRun`, retain definition/schedule revisions and increment control revision once.
An admin pause uses those same run/revision checks and reason `admin_requested`.
`root-stop-evidence.ts` validates member and ownership history strictly before the pause
with the existing membership calculation. It requires a joining event before any role change
used as proof. The actor must have been an active Owner/Admin.
Later demotion or removal cannot invalidate that saved prohibition. Malformed, foreign,
missing or later role evidence refuses; cleanup does not require current IAM access.
The due's `rootId` is a routine reference, not the allocated budget root id.
Later edits or reassignment do not replace those frozen facts. Both owner and admin sources
use `routine_stop`, retaining the exact source reference and the first saved budget reason.
The server owner command saves intent. Its separate internal cleanup operation reuses
exported `readRootStopEvidence` and calls `stopRoot` for an existing allocation.
The bridge supplies its two-second cancellation deadline to this reader, covering both
source lookup and routine history validation. Other callers retain the ten-second default.
Routes and subscriptions remain later work; execution remains disabled.
Chat turn close, completion or failure counts as turn-end evidence. Requester removal
or close on participation, or requester removal on member, counts as access loss.
Access-loss evidence must not precede the root's saved admission position. An old
removal cannot stop a new root after re-invitation; the old root stays stopped.
Parent removal and creator departure remain for activation reconciliation.
`libs/models/main/test/root-stop-evidence.test.ts` checks exact references, rejected evidence, serial
ordering, lost replies, duplicate-window expiry, old writers and PostgreSQL replay.
The internal routine cleanup caller is described in the server contract.
Root grant/dispatch and retry checks are described below. The child
dispatcher remains separate work. Access-loss and budget-root interruption remain later work.

## Durable budget turn stops (P3-14 PR 4a; Part of #55)

`stop-budget-turns` subscribes to `budget.ceiling_set` and `budget.exhausted`.
The caller supplies the content database separately from the handler job database.
It folds through the source event and requires the conversations checkpoint in that
content database to reach the event position. It reads saved computer admissions with their original payer
and position. Queued human messages use the personal default from before their saved
message position, or the session payer. The provider summary retains default changes
and their positions, so delayed handling and admission choose the same payer. Work
queued before setup uses the first configured default; no configured default still refuses.
`budgetStopId` selects affected work. Each conditional conversation append uses
a deterministic id from silo, stop id, conversation and turn. Conflicts reread;
lost replies retry without a second stop. Existing Stop and terminal reports win.
Waiting approvals use the existing turn-stop invalidation. No computer is required.
Replay updates tables only. Jobs can retry cleanup but cannot reopen stopped work.

Provider status reads only the saved switch-on flag. It does not need call details
from older spending holds.

The provider admission summary now folds spending stops while reading its existing
budget history. First admission checks active stops and stops after the queued message position.
Renewal and model, MCP and memory dispatch use that message position from their existing
conversation summary. Legacy dispatch records with no message retain the computer
admission position. Admission checks again after the computer append, before returning
a pass. A saved stop does not wait for the handler to prevent a send.
History loads precede the short access check. Reader authority streams are unchanged.

Tests use real NATS, PostgreSQL, OpenFGA and a recording model gateway. Bridge
stop-first delivery and reconnect coverage are deferred to PR 4b. Computer grant
removal, status APIs, screens and fresh-install qualification are NOT RUN here.

## Reading a saved turn stop

[The Server bridge](../../../../../apps/server/src/chat/budgets/bridge-budget-stops.ts)
sends the stops selected by [pendingBudgetStops](pending-budget-stops.ts).
Keep only the first stop with a reason per turn. Exclude turns the caller
already closed and all turns completed or failed anywhere in these rows.
Do not change the caller’s set of closed turns. The bridge handles retries.

`turnBudgetStopDetails` reads the existing `turn-budget-stops` summary. It selects
at the human message position, like renewal, or uses the saved chat stop id.
It copies only reasons matching the admitted payer and assistant. Unknown saved
stop ids fail closed. `queuedPayer` is shared with the handler for unstarted work.
The summary also retains call positions to order reservations and unreserved
admissions together. `BudgetState` keeps the optional saved settlement `outcome`,
so a confirmed non-dispatch differs from an ordinary zero-cent charge. Call statuses
use the reservation and its dispatch record; expiry never proves non-dispatch after
admission. Only calls with the requested conversation and turn are returned.

## Root checks and trusted model retries (P4-8 PR 5 and PR 5b; Part of #90)

`grantModelCall` in `call-retry.ts` handles both legacy and managed model branches.
It finds the root from the verified conversation and turn, passes it to `reserve`,
saves the decision, then calls `admitDispatch` with the exact body digest and root.
MCP and memory grants pass that same root through `checkBudget` and the saved permit.
The actor checks root identity and permanent Stop after `fresh()` in its serial queue.
It uses the root admission position for spending stops. A stopped root releases an
unadmitted hold through `appendNotDispatched`, which refuses any send or usage evidence.
A changed dispatch root conflicts before any write or release. Older internal callers
may omit the root on a held call; the actor copies it from the saved hold before checking.
The new optional event field keeps older admission records readable.

For rooted models, `retryDigest` hashes JSON `[silo, rootId, computerId, generation,
conversationId, turnId, threadId, bodyDigest]` with SHA-256. `bodyDigest` hashes the
exact request body forwarded by the gateway to the decision service. The pinned
gateway may re-encode JSON for the provider. All identity fields come from verified credentials
and the saved turn. Headers and agent-chosen retry ids cannot select a hold.
The actor checks retry state in its serial queue before applying a new spending bound.
Recovery checks current root and spending stops again before returning the old hold.
Only an open, unadmitted hold with no send, effect or security evidence is reusable.
The amount and complete saved call must match, apart from the new random request id.
A changed tariff, payer or context hash conflicts without appending or releasing.
The helper recovers the original allow decision on `decision-<requestId>`, or saves
it there if missing. Concurrent decision appends recover the same saved event.
Admission grants one send and checks the hold's body hash. A lost admission reply
or an admitted call's timeout never authorises a resend; its full hold remains.

Both legacy and managed model branches use this helper. Non-root calls, provider
checks and egress retain their existing paths. Settlement keeps the original payer
and tariff and accepts late usage once. Roots stay out of `budgetSummary`; refusals
use fixed text. No source-evidence reader, stop caller, route, activation or running-turn
interruption is added. `call-retry.test.ts` uses real NATS, PostgreSQL, OpenFGA,
the pinned gateway and a recording upstream, with barriers for concurrent calls.
The managed retry assertion reports only a refusal stage and a fixed reason. Its
observers retain the original access and actor calls and never print request data.
`call-retry-guards.test.ts` checks each retry digest input, saved-decision field,
changed call binding and unsafe hold state before later admission checks can hide
a missing guard. It also checks spending stops on recovery, Stop after a paused
access check, and provider, effect and security evidence before a zero release.
Refusal response tests require fixed text even when the internal error holds private
values. The memory dispatch tests also stop only the root through allowance exhaustion;
conversation Stop cannot hide that check.

Ordinary chat calls without a root allowance do not reuse reservations. Replaying
an identical request can create another dispatch and charge again. Codex request
and stream retries therefore stay at zero. `chat-retry-cost.test.ts` checks this
with real NATS, PostgreSQL, OpenFGA and the pinned gateway: two identical requests
produce two dispatches, each settled at one cent by the stand-in provider.
Fresh-install qualification and paid calls: NOT RUN.

## Original ceiling lookup (P4-26 PR 1; Part of #108)

[budgetChange](../../../../budgets/ceilings/src/budget-change.ts) replays the existing budget stream with a ten-second history deadline.
It selects the exact `budget.ceiling_set` command and derives its saved stop from the
shared budget fold. There is no SQL command ledger. Current access controls the
receipt fields; only the active original `setBy` caller can use the minimal receipt.

`BudgetActor.configure` loads previous-command history before `configureBudget`
starts its write check. Membership history has its own ten-second deadline too.
A saved retry compares event type, stream, silo and the complete ceiling payload,
including `setBy`, before returning the original receipt. The expected revision is
not part of the saved payload. Budget reservation churn still conflicts; the existing
managed switch-on revision rule is unchanged. Each new change appends once.
`test/actor.test.ts` covers original receipts after restart, writer replacement and NATS duplicate expiry,
changed callers/payloads and unchanged event positions on retries.

## Spending choices at save (P4-26 PR 3, first part; Part of #108)

For `POST /budgets` the [listener](../admission/decision-internal.ts) preserves the
[original JSON value](../../../decision-request/src/signed-value.validator.ts). Check the command
signature and silo before applying the budget schema. Changing the order or adding
an ordinary field after signing returns `403`. A correctly signed command with an
unexpected field returns `400`. The request reader rejects reserved JSON keys before
these checks and the listener returns `503`.

[`configureBudget`](budget-config.ts) calls [budget-scope.ts](../../../../budgets/choices/src/budget-scope.ts)
for each new command. It loads the chosen
team or shared assistant, its owning team and computer, or the newly chosen default
payer. The shared `readBudgetResource` reader supplies both saving and choice pages.
It keeps creation details, current activity and permanent retirement facts in incremental
stream summaries. Each of the three kinds keeps at most 64 streams and 2 MiB, including
variable-length names and ids. It checks silo, subject, resource ids and restored positions.
Cold reads share a ten-second deadline before the two-second write access check. Unknown or foreign groups and personal, inactive or retired
assistants refuse. No replacement payer or assistant is selected.

The access check watches those exact subjects and compares their loaded positions
before checking current Owner/Admin membership and OpenFGA. It keeps that same
check for the actor's switch-on retry. Saved commands still check current caller
access, but skip scope validation and return their original receipt. Changed scope,
scope id or default payer with the same command id conflicts. Checks add no events.

`test/budget-scope.test.ts` uses real NATS, PostgreSQL and OpenFGA. Barriers cover
deactivation, retirement and demotion after loading and during access checking.
It checks refusal positions, exact retries, no substitution and identical replay.
The existing server budget tests now use real groups and a shared assistant.

The [scope choices route](../../../../../apps/server/src/models/budget-choices.ts)
calls [loadPage](../../../../budgets/choices/src/budget-choices.ts) with a silo, store and database.
Read group and model access checkpoints as needed, candidate ids, limits and
resource summaries within one ten-second deadline. Check the deadline before
each query and before returning the page. Send the same deadline to the
[team or assistant query](../../../../projections/main/src/model-access.ts) and
the [saved budget read](../../../../budgets/pages/src/budget-read.ts). Only a caller supplying an event
store also asks for a separate replay. A missing checkpoint means
the page may still change. Advance from the last examined id even when a page
has no eligible choices. When the budget table is behind, report the limit as
unavailable. Preserve a recorded limit of zero cents. A database timeout ends
the read. Personal choices remain unavailable.
Fresh-install qualification: NOT RUN. No dependency or event type was added.

Spending saves also read saved budget history within the separate ten-second limit.
Only a current saved default of exactly `installation-default` can be reused without
a team stream, both when selecting the global default and when setting its
`paying_group` ceiling. Startup and `migrateBudgetDefault` already record that payer.
Both paths read budget history before the two-second write access check. The expected
budget position still prevents a save if that history changes before the append.
Every other default, including an unknown id already saved in older history, needs
a real team in this silo. It creates no team and never changes the payer without
the admin choosing it.

Choice refusals return HTTP 422 with exactly
`{"status":"refused","reason":"spending_choice_unavailable"}`.
Caller membership and OpenFGA permissions are checked before this reply. Lost
Owner/Admin access still returns 403. A malformed command returns 400. An
unexpected failure returns 503 even if the actor throws a value that is not
an Error. [The private route](../admission/decision-internal.ts) preserves a
Zod validation failure and passes the error to [refusal.ts](../../../../budgets/choices/src/refusal.ts).
Only a stale choice can add a reason to the refusal body.

## Native request cost and dispatch (P4-11 PR 2g; Part of #93)

`reserveNativeCall` takes the raw body instead of caller cents. It uses the strict
request schema shared with `decision.ts`, requires the turn model within the saved
scopes and asks the actor for one send permission.
Invalid JSON, extra fields, another model, n other than 1 and output bounds outside
16–2,000 refuse before any budget event. The schema's behaviour is unchanged.

The actor's internal reservation recovery and dispatch methods accept the checked
root turn separately from the child's turn. Native checks require `fresh()` before
checking capacity. Dispatch checks Stop and exhaustion on that root, saves one
admission and preserves the ID after a lost reply. Unsent calls use
`appendNotDispatched` to settle at zero. No new event or wire field is added.

Tests use disposable NATS, PostgreSQL and OpenFGA. They cover usage reports, strict
body refusal, one dispatch including lost replies, Stop, concurrent replies,
queued revocation without stopping the root, mandatory fresh access, allowance
preload before the short access check and another writer's Stop during confirmation.
The route test withholds a valid body until the disabled response arrives.

`reserveNativeCall` now uses `grantModelCall` with the checked root id and root
turn/thread. The child keeps its own turn/thread on the hold. Its internal caller
supplies a verified, silo-unique call id and the existing decision-saving callback.
No production route calls it; authenticated bridge delivery of call identity remains row 3.

Native `retryDigest` hashes JSON `[silo, "native", callId]`. It deliberately excludes
the body and binding: changing them under the same call id must find the same call
and refuse a duplicate send. The actor compares the exact body digest,
complete call binding, including delegation, generation, model,
tariff and payer. A retry uses the original reservation and request ids and recovers
the exact saved allow decision. Unknown reads leave the attempt pending. Ordinary call retry
identity is unchanged. Native holds save `accessExpiresAt` in Unix milliseconds,
converted from the remaining original access deadline before reservation. Replay keeps
that date. Recovery checks it before decision saving and before and after each access
refresh in the actor queue. Expiry before recovery adds no decision or budget event;
expiry during dispatch releases only proven-unsent work at zero. Older native holds
without the date refuse recovery. Ordinary call recovery is unchanged.

The existing PostgreSQL `budget-leader:<silo>` session lock elects the single writer.
Tests use that lock during writer reload, separate NATS clients and barriers to race
two retries. They assert one hold, one decision and at most one dispatch admission.
They also cover lost committed reserve, decision and dispatch replies; changed
bindings without replacement or release; Stop and deadline expiry after reservation;
and production refusal with no body read or hold. Previously admitted or unknown
work remains held. No event type or browser/header identity is added.

Native token minting, both `multi_agent=false` settings and the refusal before body
reading remain unchanged. Row 3 owns enablement. Fresh-install qualification: NOT RUN.

Regression checks also remove six guards one at a time: queued access refresh,
allowance preload and renewal, root-turn forwarding at dispatch and retry, and
single admission after a lost reply. Each removal fails its targeted test at the
expected assertion. The guards are restored for the passing runs.

## Spending call accounting (P4-26 row 8, first part)

[Accounting](accounting/accounting.ts) applies live and replayed changes.
[Current effects](accounting/current-effects.ts) checks which amounts agree.
[Rebuild](accounting/rebuild.ts) holds the lock during comparison and replacement.

`readSpendingCalls` supplies the server’s
[call spending API](../../../../../apps/server/README.robot.md#bounded-call-spending).
It returns 20 rows by default, at most 50, plus `next`, the last reservation position when another page
exists. Pass that position as `after` with the same silo and filters. Indexes cover
silo/position, payer, assistant and both filters, with or without `month`.
The optional `month` is strict `YYYY-MM` with months 01–12. It selects the original
UTC reservation month from the saved time, including charges recorded later.
Older open holds still reduce current capacity even when this page omits them.
Each query shares a two-second
read deadline by default; callers may supply their remaining deadline. Returned
`sequence` and `generation` describe the budgets checkpoint read before the rows;
they do not promise an immutable snapshot across pages. Later settlements keep the
original position. No read loads `model_budgets` or reads event history.

`accounting.ts` owns the existing budgets projection and its new `model_budget_calls`
table. It uses the shared budget fold. Rows keep the original identity, time,
attribution and settlement evidence. A null settlement means no charge has
been confirmed. Zero is a confirmed amount except for an explicit unknown
placeholder. Missing usage remains reviewable. Conflicts count once at the
largest recorded amount. No private call text is copied.

Version 7 rebuilds totals, calls and effects using reported usage only.
It replays installed data and replaces all four tables in one transaction,
retaining reader grants, event receipts and the checkpoint. Verification compares all
four tables, reading call and effect rows in batches of 200. An incomplete legacy
call that the shared budget fold cannot read makes the upgrade and reader unavailable;
it does not invent attribution or claim an empty result. Missing upgrades also refuse.
The existing actor remains the only money writer. Replay receives only an event
reader, runs no reactions, and cannot dispatch, settle, release or schedule work.

`test/accounting.test.ts` uses real NATS/PostgreSQL and actor writes for two payers
and assistants, mixed paging, conflicting/duplicate settlement, UTC rollover,
upgrades, locked-read deadlines and replay equality. Existing root tests still exercise the same projection.
Callers must check current finance access once after loading. There is no authority
fence on this read. Effect detail, impact previews, root/routine joins and screens
remain later work. Fresh-install qualification: NOT RUN.

### Saved effect accounting records (P4-26 PR 8d; Part of #108)

The exported `readSpendingEffects` in `accounting.ts` reads `model_budget_effects`.
It returns 20 records by default, at most 50, selecting one extra row to find the next
page. `after` is the last returned original event position; optional `permitId` narrows
the silo's records. Both query shapes have ordered indexes. `sequence` and `generation`
describe the checkpoint read before the rows, as with call reads. These are not snapshots
across pages. The shared read deadline defaults to two seconds. Missing tables,
outdated versions and expired reads refuse; there is no history or budget JSON fallback.

Each saved observation, uncertainty or resolution keeps its own event id, position,
time, type, outcome and applicable integer cents. Zero differs from a missing amount.
Redelivery keeps one row; conflicting observations keep separate rows. Resolver and
change references require the matching server, human and permit binding used by resolution
receipts. Evidence references, usage, private work fields and event payloads are not copied.
A saved resolution does not confirm an outside effect, settle money or release a hold.
Late records leave the call's original month and hold unchanged.

The existing budgets worker writes these rows in the checkpoint transaction. Replay
checks every comparison batch and replaces the tables together, without reactions or
event appends. `test/accounting.test.ts` covers mixed paging, duplicate delivery,
resolver identity, late evidence, bounded indexed reads, missing/locked tables,
old-version upgrades, grants, corruption beyond the first batch and replacement rollback.
Callers must check current finance access once after loading, including failed loads.
The server exposes it through the [saved effect API](../../../../../apps/server/README.robot.md#bounded-saved-effect-spending).
The reader itself grants no access and changes no settlement or hold.

## Current effect accounting (P4-26 PR 8f; Part of #108)

`readCurrentEffects` in `accounting.ts` is internal. It takes a required global log
position, captured by its caller under the same data deadline, then reads 20 rows
by default or at most 50. One extra row determines `next`, the last returned original
reservation position. It selects explicit safe fields from `model_current_effects`,
ordered by silo and position. No event history, saved-effect scan or budget JSON is
loaded by a page. Missing tables or metadata, old versions, a checkpoint behind the
required position, a changed generation and expired reads refuse. All three queries
share one deadline, defaulting to two seconds. Callers must check current finance
access once after successful or failed loading. This helper grants no access.

Each permit has a fixed-size JSON record with safe accounting fields, two observed
amount extremes and the latest resolution outcome/amount. Evidence arriving before
a reservation is retained at position zero and omitted from pages. The projection
uses the effect stream identity, as `readEffect` does. It loads and updates only that
permit. Reservation order, payer, assistant and UTC date remain unchanged; budget and
effect positions report the latest applied records for that permit. Usage, private
work, evidence payloads and resolver details are absent. Page selection omits the
internal amount extremes and resolution fields too.

`currentEffectState` shares the existing detail read's rules. A saved resolution
without accounting settlement stays pending and keeps its hold. Conflicting amounts
remain unknown; accounting supplies the full safety hold and maximum settled cents.
Uncertainty records do not by themselves undo a recorded settlement. These states
never prove an outside action succeeded. Checkpoint and generation describe progress,
not an immutable snapshot across pages; later evidence can update the same row.

The budget projection checks each event against the Events catalogue before
reading references or amounts. The history and current tables use the same
checked report. A report's stream names the permit for its current status.
Only a matching server resolution, reservation, human and permit can identify
the person who resolved it.

The budget projection's apply function uses three database queries per reservation
or settlement. The runner still records receipts and checkpoints separately. One
indexed join reads the budget and the permit's earlier evidence. A second query saves the call.
The third saves the budget and current effect together, inside the runner's existing
transaction. TypeScript still validates the records and calculates all money and state.
Missing joined rows are distinguished from malformed saved JSON, which still refuses.
The query-count regression retains early evidence and checks both the call and budget.
It failed with five queries before this change. The 213-call paging/replay test keeps
all its assertions, two-row pages and its original 30-second limit.

[Projections](../../../../projections/main/src/budgets/README.md) sets up the spending
indexes and reads the tables for comparison. Models applies the event and checks
the cost in cents.

Upgrade and shadow replay compare every 200-row batch and replace all four tables,
receipts and checkpoint together, retaining table objects and reader grants. Failed
replacement rolls back. Tests compare detail reads, two payers/assistants, old-month
holds, zero releases, late/conflicting settlement, duplicate delivery, paging, bounded
reads, missing/lagging/locked indexes, corruption after 200 rows and replacement failure.
Saved-effect volume checks separate verification from repair and upgrade, with a
60-second fixture limit for each case. Production reads still have two seconds.
Replay has only an event reader and starts no reactions or appends. Existing HTTP and
list contracts, money writers, impact, joins and screens are unchanged.
Fresh-install qualification: NOT RUN.

## Bounded current effect pages (Part of #108)

`readCurrentEffects` accepts only a finite continuation query with a limit from 1 to 50.
It reads indexed rows for the configured silo and preserves reservation order. A page
returns only permit id, original position, payer, assistant, reservation time, exact held
and settled cents, state, conflict and the two saved effect positions. Missing amounts
remain null. Pending resolutions do not prove settlement, and a conflict can retain a
charge and the full hold.

The continuation binds the route, silo, limit, projection generation and last position.
It cannot be reused across routes, silos, limits or projection rebuilds. The server captures
progress once and shares the two-second deadline across capture and the bounded queries.
This reader never loads an event history, budget JSON or conversation. It does not append
events, settle, release or call an upstream service. Missing or unusable projections stay
unavailable. Fresh-install qualification: NOT RUN.

## Restoring a missing default payer

[Default payer migration](../../../../budgets/ceilings/src/budget-migration.ts) runs with writers stopped or with the
writer lease held. A new silo has no budget events yet. The actor sets its initial
limits. An existing silo keeps its default payer when one is already saved.

For an older silo with no default payer, replay its budget first. Preserve both
spending limits and append one `budget.ceiling_set` at the last observed sequence.
Refuse a conflicting append so a newer change cannot be overwritten.

## Budget writer recovery

[BudgetWriter](../../../../budgets/writer/src/budget-writer.ts) retains the exact pending event, expected position and publication
evidence before calling `store.append`. It tracks ready, recovering and ownership-lost
states. Recovery reads after the last successfully applied position and recognises its
own pending command before checking for another writer. Only managed-provider switch-on
may otherwise advance history without stopping the actor. Its reservation restriction stays.

Unchanged conditional refusals retry with both subject and global conditions and the
original access callback. Without that callback, unchanged contention is refused. Definite
non-publication and input collisions refuse one request. Unknown results block decisions
and releases until a complete recovery read succeeds. An empty read never disproves an
earlier delayed publish. If it remains unresolved, the existing lease-controlled writer
replacement and startup append must exclude that write before replay can serve requests.

Saved duplicates apply their original payload once without moving the position backwards.
Recovery checks every intervening event before accepting a duplicate. Another writer's
change stops the old actor before it can overlook that writer's recorded charges.
Application failures restore the last good state before replay retries the saved row.
Admin ceiling history is prepared outside the money queue, using its existing ten-second
read limit. The access check then starts its two-second limit. Its exact deadline passes
through queue waits, recovery, publishes and final checks. Callers with an existing access
deadline keep that earlier limit during preparation too. After queue waiting, the actor
reads only events added since preparation to find a concurrent save of the same command.
An identical payload returns that saved receipt before checking the requested revision;
a changed payload or administrator still conflicts. The catch-up read and final access
check share the original deadline. A late
saved admission keeps the hold but grants no send. An already expired request cannot
publish a release either; existing later evidence checks can release an unsent hold. `requireCurrent` refuses while recovery
is pending. Restart and replay preserve admissions, root allowances and integer-cent holds.
Before a saved child root starts, the actor catches up with budget events and checks
its remaining cents and all current ceilings. A lower ceiling can refuse the start
even when the root was allocated earlier.

A failed final check retains private evidence of its own newly saved admission on that
error instance. Egress consumes this evidence once to record the existing refused outcome
before relay registration. Generic errors and earlier admissions provide no such evidence;
this does not restore consent or a send permission.

Budget writer recovery is the first part of #576's correction, superseding #671.
The approval retry behaviour is described below. Existing evidence and binding checks stay.
The retained 53/60 approval-load result and the replacement-path checks are recorded in
[the retry diagnosis](../../../../../docs/process/budget-approval-retry/diagnosis.md).
`test/budget-recovery.test.ts` covers delayed publication, failed recovery reads, saved
payloads and failed application. The two named call-retry and root-budget money tests stay unchanged.
