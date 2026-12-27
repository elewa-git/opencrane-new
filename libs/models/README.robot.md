# Models and silo spending

For people, read [README.md](README.md) first.
Use `@opencrane/people` for saved membership and ownership checks.

## Permission records

The [request handler](decisions/handler/src/decision.ts) keeps a separate
[DecisionAudit](decision-audit/README.robot.md) for each call. Record
the verified identity only after the turn and access checks. A failed
append cannot produce a permit or a second denial record.

## Checking grant results

For lists, use `projectionCheckpoint`, `projectionStatus` and `publicGrantRow`
from `@opencrane/models-access/projection`. [Grant progress](access/src/access-projection.ts)
compares table updates with a saved event position. Server checks access first.

Use the [shared errors](access/src/access-change-errors.ts) through
`@opencrane/models-access/errors`. The [grant routes](../admin/requests/src/permission-routes.ts)
match the same classes for both models and tools, so an uncertain write
does not look like a refused change. See the [error contract](decisions/README.robot.md#grant-changes).

## Find a contract

Start with [test setup](#run-and-test) to run the checks from the repository root.
This guide covers [tool access](../tools/catalogue/README.robot.md#per-tool-policy-p3-1), [catalogue updates](../tools/catalogue/README.robot.md#publication-preparation-p3-4-pr-2a-part-of-45)
and [hosted tools](../tools/catalogue/README.robot.md#hosted-image-admission-receipts).

- [Model admission](decisions/README.robot.md) covers turn access, Memory and web connections.
- [Provider selection](providers/changes/README.robot.md) covers saved changes,
  the last key check and retirement previews.
- [Provider admission](providers/README.robot.md) covers activation and draining.
- [Accounting](../budgets/accounting/README.md) describes the current charge shown in change history.
- [Usage records](../events/models/usage/README.robot.md) define the token counts on a receipt.
  `ingestUsage` sends [provider reports](../events/effects/README.robot.md#gateway-reports)
  to a `GatewayUsageReporter`. Keep denials and tool observations on the
  Gateway. Advance the file offset only when the writer
  confirms the record. A failed acknowledgement leaves that line available for
  replay. The installed launcher uses the
  [local reporter](../budgets/settlement/README.robot.md#local-usage-reports).
- [Model pricing](pricing/src/pricing.ts) supplies active models and the prices for saved receipts.
- [Spending](../budgets/README.robot.md) covers limits, reservations and recovery.
  [Access checks](../budgets/reconciliation/src/effect-access.ts) for a saved resolution
  run after the read settles. Only a write needs a final check before saving.
  Server calls [loadPage](../budgets/choices/src/budget-choices.ts) before it checks
  current administrator access. The reader does not grant permission to save a limit.
  [Ceiling commands](../budgets/ceilings/README.robot.md) match receipts to the original change.
  [Budget state](../budgets/replay/src/state.ts) applies saved events in order.
  [pendingBudgetStops](../budgets/stops/src/pending-budget-stops.ts) selects stops from
  rows already loaded by Server. It neither opens a socket nor reads another stream.
- [ChatGPT sign-in](chatgpt/README.robot.md) covers linking, renewal and personal plans.
- [Tool account management](../tools/credentials/README.robot.md) covers OAuth, personal and company credentials and cleanup.
- [Test setup and results](../../tests/integration/models/README.robot.md) cover fixtures and recorded results.

## Spending page continuations

[Accounting](../budgets/accounting/README.md) supplies the spending rows,
projection position and generation to the [report readers](spending/pages/README.robot.md).
Use `@opencrane/budgets-accounting` for the database queries. Import `loadPage`
from the report's page module for public replies. The
[cursors](spending/cursors/README.robot.md) check the report and silo.
[Server](../../apps/server/src/models/README.md) checks access after the read.

## Private listener

[Approver](../../apps/approver/README.md) uses `@opencrane/models-decisions-handler`
to create a request handler. `@opencrane/models-decisions-contracts` describes the
inputs and lifetime of that listener. The pricing table comes from
`@opencrane/models-pricing`. The application opens and closes the socket.

The [Ops preparation test](../../apps/ops/test/memory/maintenance/memory-prepare.test.ts)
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

The [private launcher](../../infra/dev-stack/private-services.ts) supplies
Approver and [Budget](../../apps/budget/src/main.ts) to the
[models process](../../apps/server/src/models-main.ts). The development stack supplies its NATS command credentials, projection database, silo/OpenFGA
binding, lifecycle public JWKS file, `TOKEN_ISSUER`, state directory and private ports. On a fresh stream, the model process explicitly
records `installation-default` as the personal paying group; installation may
override it with `DEFAULT_PAYING_GROUP_ID`. Replay never replaces a stored default.
Server uses `GATEWAY_COMMAND_URL` and the existing `TOKEN_SIGNING_KEY_FILE` and
`TOKEN_ISSUER` to send signed commands. Only the
[command listener](../../apps/agent-gateway/src/commands/README.md)
accepts them. [commandRoutes](gateway/service-commands/src/gateway-commands.ts) binds the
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
Never rerun it as a normal gate. [Evidence](../../docs/process/models-evidence.md)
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

Pass [NativeTurn](decisions/native-delegation/src/native-call.types.ts) to [checkNativeCall](decisions/native-delegation/src/native-call-check.ts)
with the authenticated Computer, verified sequence, signed turn and original access
times. The [descendant check](decisions/native-delegation/src/descendant-admission.ts) takes the
deadline and reuses the start time if present. A valid delegated turn still cannot
use the public route. An internal reservation also needs the submitted bytes,
call identifier and callback that records the permit.

## Access timing

Check the [release fields](../events/tools/credentials/README.robot.md#release-for-one-request)
before confirming the selected account. Earlier audit records cannot authorise a new call.
Issuing a personal release, checking its duration and limiting the permit all use
[the same 30-second limit](../events/tools/credentials/README.robot.md#stored-values).
An earlier account expiry shortens the release. The broker checks the remaining
time and transfers the remaining duration from the event store clock to the HTTPS clock.
[Personal delivery](../tools/credentials/broker/src/personal-mcp-dispatch.ts) binds the outcome recorder at admission.
Only the final broker callback gives the credential to the
[remote adapter](../tools/remote/src/exchange.ts).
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

[Agents](../agents/personal/onboarding/README.robot.md#completion) records `onboarding.completed`.
It calls `currentMembership` and
[`personalAssistantId`](../people/main/README.robot.md#personal-assistant-id)
from People to check who may complete the saved welcome. Models uses the
same ID when checking personal Memory grants. Read and write access to that
collection use separate [resource names](../events/grants/src/changes.ts)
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

[Tools](../tools/approvals/README.robot.md) calls `readApproval` and
`approvalActivity` in Models. It also uses `invalidatesApproval`,
`activityReadOptions`, `ActivityReadOptions` and `utcInstant` so status reads
apply the same rules as a decision.

The [turn check](../conversations/turns/README.robot.md) matches completions,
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
through the gateway. See the [offline read diagnosis](../../docs/process/stage-b-read-failure/receipt.md).

## Takeover approval cancellation

The [cancellation contract](../events/tools/approvals/README.robot.md) checks the saved fields.

`readApproval` reuses `readComputerControl`. Only a verified control with the exact
assistant and affected turn can cancel. Computer identity before the approval request
supplies its computer id and generation, including older resume records without a new
generation. A newer replacement cannot cancel consent from a different generation.
The existing conditional append and readback save one `approval.cancelled` with
`cancelReason: takeover`. Concurrent readers and a racing decision reload the saved
result. Used consent retains dispatch evidence and cannot retry during matching control.
History loads do not add conversation or computer streams to access watches.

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

## Related checks and settings

### ChatGPT account linking

[Client registration and renewal](chatgpt/README.robot.md#chatgpt-account-linking).
The [plan client](chatgpt/client/src/plan-client.ts) runs in Server.
Use it for account commands, checking offers and confirming one private message.
Only the private [models process](chatgpt/account-routes/src/route.ts) handles stored grants.

### Offline personal plan admission

[Personal plan offers and admission](chatgpt/README.robot.md#offline-personal-plan-admission).

### Grant memory budget and queue

[Grant counts, queue limits and measurements](decisions/README.robot.md#grant-memory-budget-and-queue).

### Loaded memory before dispatch (P4-15 PR 2d; Part of #97)

[Access checks before sending a request](decisions/README.robot.md#loaded-memory-before-dispatch-p4-15-pr-2d-part-of-97).

### Egress socket checks

[Checks before connecting to a destination](decisions/README.robot.md#egress-socket-checks).

### Private egress admission (Part of #61)

[Private connection checks](decisions/README.robot.md#private-egress-admission-part-of-61).

### Relay startup and revocation checks (Part of #61)

[Relay recovery and revocation](decisions/README.robot.md#relay-startup-and-revocation-checks-part-of-61).

### Recorded draining before managed calls

[Draining and managed calls](providers/README.robot.md#recorded-draining-before-managed-calls).

### Monthly budgets (P3-13)

[Monthly limits and reset dates](../budgets/README.robot.md#monthly-budgets-p3-13).

### Scheduled connection scans (P3-8 PR 3f; Part of #49)

[Cleanup schedule and recovery](../tools/accounts/README.robot.md#scheduled-connection-scans).

### Personal tool renewal

[PreparePersonalOAuth](../tools/credentials/selection/src/selection.types.ts) takes the member id and the tool
server id. It returns a promise with no credential or access decision. The caller
must still check the selected profile and permission to use the tool.

### OAuth account checks

The [operator settings](../tools/credentials/oauth/src/oauth-configuration.ts) are shared by personal
and company selection. `oauthConfigurationDigest` covers the entire checked
configuration, including the identity verifier. A mismatch prevents reuse
of the earlier sign-in request.

[Tools](../tools/accounts/README.robot.md#oauth-callback) imports the
[endpoint digest](../tools/credentials/registration/src/server.ts), [scope format](../tools/credentials/oauth/src/oauth-configuration.ts),
[saved tool policy](../tools/credentials/oauth/src/oauth-policy.ts) and [renewal time](../tools/credentials/oauth/src/oauth-refresh-fold.ts)
from Tool credentials. [Tools](../tools/accounts/README.robot.md#preparing-a-private-sign-in-request)
checks which permissions to request and where to return the browser.
It also owns the request and session schemas, transport and identity verification.
The shared checks cannot start a session or read a saved token.

[Tools](../tools/accounts/oauth/retention/src/oauth-access-expiry.ts)
uses the saved generation and expiry to identify a private access copy.
[Connection maintenance](../tools/accounts/maintenance/src/connection-reconciliation.ts)
checks and removes expired copies.

### Account commands

[Tools](../tools/accounts/README.robot.md#saving-a-personal-key) checks access
during a personal key save. [Connection checks](../tools/credentials/bearer/src/bearer-connections.ts)
read the published registration for the requested connection. The
[identity review](../tools/credentials/registration/src/identity.ts) identifies its free, read-only tool
and catalogue revision without accepting a key. Bind a checked subject to that
review before saving a connection. Settings editors use `oauthConfigurationDigest`.
Read the [saved generations](../tools/credentials/history/README.robot.md)
through `@opencrane/tools-credentials-history/personal`.
Save a personal connection through the [profile writer](../tools/credentials/profiles/README.robot.md#conditional-write).
It confirms the recorded event before returning the change reference.
Import `@opencrane/tools-credentials-consent` when reading the saved assistant
list or releasing a key. The [consent rules](../tools/credentials/consent/README.robot.md)
preserve the original owner's access when an older selection has no list.

### Admin personal profile metadata

[Tools](../tools/accounts/README.robot.md#admin-personal-profile-metadata) reads
the profile and checks the administrator. The [shared account checks](../tools/credentials/README.robot.md#shared-account-checks)
also serve the commands in Models.
