# Provider admission contracts

For people, read [README.md](README.md) first.
See the [Models contracts](../main/README.robot.md) for related topics and [test setup](../main/README.robot.md#run-and-test).

## Provider check routes

[Gateway routes](../gateway/routes/src/provider-gateway.ts) are for administrator checks. A connection
check reads the provider’s model list. A test request uses POST.
The launcher supplies [the verification agent](../../agents/verification/README.robot.md).
Build and check its body with the [verification contract](../../protocol/models/verification/README.robot.md). Each route
requires a signed token for `provider-verification` and forwards the command
and reservation details to Decisions. A failed authorisation service returns
503. The request to the provider uses only the headers selected for that provider.

[The provider handler](verification/src/provider-routes.ts) checks the signature against the original command.
The [signed value check](../decision-request/src/signed-value.validator.ts) leaves the key order and
all extra fields intact until that check has run.
[The listener settings](verification/src/provider-routes.types.ts) supply the token issuer, membership
checks and key service together. Only the [command listener](../../../apps/agent-gateway/src/commands/README.md)
receives `/providers/verify` with a command in the request body. For a provider
call the gateway forwards the same command in `x-provider-command` to Approver
at `/authorize/providers/`. Refuse an invalid signature
with HTTP 403 before validating command fields or a reservation. A malformed
signed command returns HTTP 400. Neither response includes a provider key.
[The route test](../../../tests/integration/models/providers/test/provider-routes.test.ts) checks both paths and
verifies that changing the order of the signed fields invalidates the request.

## Provider turn contracts before activation

P4-22 row 4 is split. This first change records and signs provider identity and
preserves it in reservation replay. `turnSchema` requires `providerId` and positive
`bindingSequence`. The separate legacy parser remains available before switch-on.
Any token supplying either field must pass the required schema. Admission compares
both fields and any recorded model with the first `computer.turn_started`.
Ordinary model calls with provider claims are refused before any hold, including
when they match the recorded turn. The gateway still uses the deployment key.

Remaining work: migrate with separate resumable commands and build a switch-on
command that cannot strand running turns. Managed dispatch
also needs the real gateway proof and provider/key checks from row 5. There is no
switch-on command or retirement in this first change.

`tests/integration/models/provider-turns/test/provider-turn-contract.test.ts` uses real NATS, PostgreSQL, OpenFGA and the
pinned gateway with a recording upstream. It checks zero holds and sends for bound
or incomplete tokens, unchanged legacy traffic, matched issuance and reservation
replay with the original cents and tariff. Set `PG_TEST_URL` to a disposable server.
Fresh-install migration, paid calls and retirement remain NOT RUN.

`tests/integration/models/provider-turns/test/provider-turn-guards.test.ts` checks a signed pass with both provider fields
missing from a bound turn. It also checks each provider, position and model mismatch
before the later managed-call refusal. Malformed claims must fail before the
decision checks the turn's recorded activity. Issuance must refuse a changed task.

`tests/integration/models/provider-turns/test/provider-turn-replay.test.ts` feeds incomplete provider pairs straight to
budget replay, without using append validation. A real NATS test records usage
with a non-zero cost, delivers it twice, restarts the budget actor and delivers it
again. It checks one saved settlement and unchanged provider, model, payer and
price-table fields. It sends no provider request.

`currentMembership` accepts a separate history deadline for reads before a write access check.

[`seedOwnership`](../../../docs/api/ownership.md#migration-and-replay) uses up to
five attempts at server startup and after a token claim. Each attempt starts a
new ten-second read limit and uses the event store's own append limit.
`seedDevelopmentOwnership` shares one ten-second limit across reads, waits and
writes. It waits up to 100 milliseconds after a competing write, then reads the
owners again before trying to save them.

New owners need `member.ownership_confirmed`: see the [ownership contract](../../../docs/api/ownership.md).

`currentAdmission` supplies the most recent admission and current role to Account
and assistant setup. It keeps the last admission, latest role event and ownership
confirmations per member. A separate index groups ownership events by appointee.
Each read applies new member events first and then new ownership events so a
confirmation can find the appointment it names. The role follows the same rules as
`currentMembership`. The result grants no permission. The server checks access separately.

`currentMembership` reads only the named member and ownership streams. It returns
that member’s role and the events needed to check their access. Pending appointments
need the matching confirmation in that member’s stream. `currentOwnershipMembership`
reads each other successor once to calculate the complete owner set. It keeps
historical successors out of the positions used for write access checks. Their
later ordinary role changes cannot remove ownership.
`activeMember` can reuse a membership read completed before the write check. It
refuses a saved removal or insufficient role before reading stream positions, so a
position read outage cannot replace that refusal. It then compares both saved stream
positions before checking current permissions and applied receipts. A position change
or an expired two-second window refuses the write.
When a caller has already started its write check, membership reads use that same
deadline. They never start a new ten-second history window.

## Turn admission after the recorded switch-on event

`provider-turn-routing` keeps the current binding for each dependant and task,
while `provider-call-mode` keeps the silo's switch-on marker and latest personal
paying group from `budget-<silo>`. Admission uses both facts from the same
incremental read. Its final mode check reads only later budget rows, so an ordinary
personal start reads each new budget row once. It never reads the whole budget
stream or uses a wildcard for budget facts.
The routing summary reads new provider events before new-turn admission;
it does not retain the full history. Turn admission reads it before the short
payer check. An own binding, including a pause, takes precedence over the default.
Before the marker exists, saved choices do not alter ordinary traffic.
The decision service requires both provider claims after the marker exists.
It rechecks mode before opening a call and returning a permit. Other provider
configuration changes do not invalidate unrelated calls. Provider-bound model
calls still refuse on the deployment-key route, so they cannot spend on its key.
The managed-only gateway, startup fallback-key refusal and safe switch-on command
are not built in this slice. This marker has no production command or reaction.
`apps/server/test/models/admission/provider-turn-admission.test.ts` checks selection, pause precedence,
missing choices and original choices on replay and closure. The provider contract
test checks old-token refusal through the real gateway before any hold or send.
Fresh-install migration and managed dispatch remain NOT RUN.

## Recorded draining before managed calls

P4-22 row 4d is the first split of the remaining migration work. It provides
`GET` and `POST /api/org/providers/:providerId/drain`. POST accepts `commandId`,
`action: start | cancel`, `expectedRevision`, `expectedProviderSequence` and
`expectedDrainSequence`. GET supplies both positions, the current revision,
`draining` and `enabled`. Both operations require current Owner/Admin membership,
provider management permission and the applied provider creation receipt. POST
also requires the trusted Origin. Status uses the existing changes GET URL.

Starting a drain requires a current reachability pass, a passing model test
and at least one enabled model. The server reads those facts from the provider
events. It returns HTTP 403 with `connection_not_ready` if any is missing.
Each command makes one conditional append to `provider-*`. A same-id retry returns
the original receipt, even after cancellation. Changed arguments or a different
administrator conflict. A stale position or revision conflicts. Configuration
history is read before the two-second access check. Cancel writes a new event;
it cannot undo switch-on or return managed traffic to a deployment key.

The recorded drain stops new turn admissions and is checked again after payer
reads. Already recorded turns can renew passes, make more calls and close through
their original path. Spending checks and settlement keep the original payer,
model and tariff. Switch-on ends draining when its event is replayed.
The drain has no timer and no process-local setting. Replaying
provider events restores it. Calls do not append provider events.

Migration preparation reuses separate commands: create an explicitly named
connection; save its existing key through secret custody; select its existing
models; record explicit silo default task bindings. Each command has its own id,
receipt and status read. A failed step resumes by that id; it does not repeat earlier
steps or alter grants. An automatic first-provider default is not proof of the
old deployment key's identity. The operator must record the intended choice.

The safe switch-on command below now checks legacy turns and migration choices.
A pending legacy admission can still append later, but cannot reserve or send after
switch-on. Concurrent reservations refuse switch-on. Managed gateway startup,
fallback-key refusal and switch-off remain unbuilt. Retirement remains unavailable.
Fresh-install migration and managed dispatch are NOT RUN.

Source receipt, 10 October 2026: `fe7bf89d3113cdac4f446f8c6aa9bf7d9634c085`.
Linux worktree after `npm ci`; disposable NATS, PostgreSQL and OpenFGA;
pinned gateway with a recording upstream. This is not a fresh customer install.
PASS: all three changed test files, twice, 42 tests each; `PG_TEST_URL` set.
PASS: full lint, root typecheck, Knip, event catalogue and changelog checks.
Logs: `/tmp/p4-22-pr4d-final-pass-{1,2}.log` and `/tmp/p4-22-pr4d-*.log`.
NOT RUN: full root suite, fresh-install journey, paid calls and independent review.

Drain writes also check `expectedGlobalSequence`, captured before reading history.
This keeps switch-on on the budget stream from racing the drain append. A definite
conflict retries only while the original access deadline remains valid. Each attempt
checks the original provider position, switch-on state and caller access again.
Unrelated activity, such as `computer.ready`, can therefore finish without refusing
the drain. A provider change or switch-on still refuses it. Unavailable append results
are not retried by this command. Draining remains on provider streams, so already
running legacy calls can still hold and settle money. Switch-on on the spending
stream always ends draining.

## Safe provider switch-on (P4-22 PR 4e; Part of #104)

`providerSwitchOn` in [provider lifecycle changes](changes/README.md) is the only production writer of `provider.managed_calls_enabled`.
The [Protocol command](../../protocol/models/chat-default/src/chat-default.ts)
requires the saved provider revision and both the provider and pause positions.
Models captures the global position, then reads incremental provider, budget and computer
summaries before starting the short authority check. It validates all active bindings
outside that check. One conditional budget append uses `historyChecked` and
`expectedGlobalSequence`. A definite conflict retries within the original access
deadline after checking access and the original state again. Provider and budget
changes, including reservations and settlements, still refuse switch-on. Computer
changes that affect legacy turns also refuse it. Readiness and work reports do not.
Only computer events after the original position are read during those checks.
The budget summary uses the event catalogue's reservation and settlement
validators. It keeps unresolved reservation and dispatch identities.
Computer loss, turn closure and reservation expiry do not clear them.
Only a confirmed settlement or zero-cost release clears a hold or send; an unknown
outcome keeps switch-on refused, including a retry after a lost switch-on reply.
A validated dispatch with no reservation and exactly `model: provider-reachability`
is free, so it does not count as outstanding spending. Its admission record remains
for access, stop and single-use checks. No settlement is invented for old history.
Every reserved dispatch and every other unreserved send still needs saved settlement
evidence. Other unreserved sends have no completion writer yet and remain refused.
These history reads precede the short access check.

Before dispatch, [the provider check](policy/src/decision-provider.ts) examines each
new model list for the exact name selected for the call. A missing list or
an intervening removal refuses the call even if the model is restored.

`apps/server/test/models/providers/changes/switch.test.ts` follows real reachability, a consented model test,
model selection, an explicit default, drain and switch-on, then replays projections
and retries with a new event-store reader. Unresolved paid tests and ordinary
unreserved sends refuse until confirmed settlement. The original switch-on fixture
seeded reachability evidence directly, so it never created the dispatch that blocked
fresh installs. A separate test keeps reserved reachability dispatches blocked.
The event schema is unchanged. The saved provider position also identifies the drain
used for a retry: no drain change can save after switch-on.

A legacy start already waiting to append can finish after switch-on. Existing decision
and budget checks refuse its claimless pass before any hold or upstream send. A drain
alone is not proof that every pending admission has finished. Summaries read no keys
and perform no provider requests. Calls use the managed route after the models process
restarts with custody configured and its fallback key setting removed.

The HTTP tests use real NATS, PostgreSQL, OpenFGA and a recording gateway upstream.
They refuse open holds after computer loss and admitted sends after turn closure,
including sends without a reservation. Expired holds and unknown settlements stay refused.
A released hold and a settled paid send each allow the command to complete.

PR 4f adds command-specific settlement, release, duplicate usage, redelivery and
restart/replay proofs in `apps/server/test/models/access/provider-switch-on.test.ts`. Controlled
barriers place completion after the captured history position and conflicting
settlement immediately before append. Both refuse with 409. A retry after unchanged
settlement or release returns the original receipt, including after a lost reply.
Late uncertainty that reopens a hold makes the retry return 403 without another marker.
The status GET still returns the historical receipt; refusal does not undo switch-on.
The retry checks the global position too. Reopening a hold between its budget read
and access check returns 409. A later retry reads the reopened hold and returns 403.
An accepted zero-cent release with non-dispatch evidence clears reopened uncertainty
when no final amount conflicts. Settlement saves that release once. Redelivery,
a new actor and event-store reader, and projection replay preserve the zero hold.
Conflicting usage amounts keep the full reservation held and switch-on refused,
even if the release was accepted before those amounts arrived.

Replay uses a new event-store reader and budget actor, restarts the HTTP server, and
rebuilds the PostgreSQL budget projection. Original payer, tariff, charges and mode
are preserved, with no new holds, dispatch admissions, provider requests or custody
reads. Actor startup may record its usual budget-period event. This is an isolated
test fixture, not models-main startup or fresh-install qualification. Paid calls,
dev-stack switch-on and a journey are NOT RUN.
