# Model and tool access tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Models](../README.md) › Model and tool access tests

**Checking access before an assistant makes a call**

Choose an account and check access → **Test whether the call can proceed** → Send the call or refuse it

An assistant needs the right account, connection and permission before it uses a model or tool.
The tests in this folder check account selection and credential access.
Related integration suites check the start of a call, payment choices, spending limits and the final
usage report. A failure in these checks could mean that someone is charged twice, a removed
member can still spend, or a private error reaches a reply.

## What it is responsible for

Two local checks cover [account selection](connection-selection.test.ts) and
[credential access](credential-broker.test.ts). The [Memory rights test](../../../../tests/integration/models/memory/test/memory-rights.test.ts)
belongs to the [Memory integration suite](../../../../tests/integration/models/memory/README.md).
The [account selection suite](../../../../tests/integration/models/account-selection/README.md) checks
[sign-in selection](../../../../tests/integration/models/account-selection/test/oauth-selection.test.ts) and
[catalogue renewal history](../../../../tests/integration/models/account-selection/test/catalogue-renewal-history.test.ts) across components.
The dispatch tests listed below check whether a call can start and proceed.

Related integration suites cover linked ChatGPT plan renewal, payer decisions, native retries,
delegated access and relay startup. The usage suite checks late reports and concurrent calls.

## Main files

This index includes tests in this folder and related work elsewhere. A path beginning `../`
leads to another package or test suite. Most checks that span packages are in the
[model integration tests](../../../../tests/integration/models/README.md).

- [Credential checks](../../../../tests/integration/models/credential-custody/test/connection-custody.test.ts) belong to the
  [credential custody suite](../../../../tests/integration/models/credential-custody/README.md), which protects account secrets.
  They share the local [provider](../../../../tests/fixtures/credentials/README.md) with the
  [renewal tests](../../../tools/accounts/oauth/renewal/test/README.md).
  The [scan controls](../../../../tests/fixtures/credentials/src/maintenance/README.md) let a test
  interrupt a cleanup pass and check the next page after restart.

- [Relay startup](../../../../tests/integration/models/startup/test/egress-startup.test.ts) checks that cancellation stops new permits in the
  [network relay library](../../../isolation/network/relay/README.md) while shutdown records
  each interrupted connection once.
- [Provider retries](../../providers/changes/test/provider-change.test.ts) live in
  [Provider lifecycle changes](../../providers/changes/README.md) and check saved fields
  and key references without connecting to a provider. In the integration tests,
  [`provider-routes.test.ts`](../../../../tests/integration/models/providers/test/provider-routes.test.ts) and
  [`provider-turn-contract.test.ts`](../../../../tests/integration/models/provider-turns/test/provider-turn-contract.test.ts) check provider
  route selection and admission behaviour.
- [Settlement](../../../../tests/integration/models/usage/test/reconcile.test.ts) checks the last report after a graceful stop, replay and a lost file.
  If a write fails, the reader retries that line before processing later reports.
- [Tool follow-ups](../../../../tests/integration/models/codex/test/gateway-follow-up.test.ts) send a captured Codex request through the gateway.
  Invalid tool results must stop before a second upstream call or budget reservation.
- [Native call checks](../../../../tests/integration/models/native-calls/test/native-call-check.test.ts) belong to the
  [native calls suite](../../../../tests/integration/models/native-calls/README.md). They exercise the signed turn, saved delegation
  and original deadline. [Access checks](../../../../tests/integration/models/native-calls/test/native-call-access.test.ts) cover revoked group
  spending and shared participation. [Native budget tests](../../../../tests/integration/models/native-calls/test/native-budget.test.ts) check that
  the public route refuses before reading the body and a retry cannot spend twice.
  Private turn caller credentials are covered in Computer's own
  [Private turn callers](../../../computers/private-callers/README.md) package.
- [Approval checks](../../../tools/approval-withdrawal/test/approval-turn.test.ts) live in Tools and distinguish
  an ended turn from a new message that makes an earlier tool approval stale.
- [Listener shutdown](../../../../apps/approver/test/decision-listener.test.ts) checks that an unfinished request
  cannot hold the private service open.
- [Spending positions](../../spending/cursors/test/spending-position.test.ts) reject saved pages from a different report and invalid positions.
- [`current-admission.test.ts`](../../../../tests/integration/models/ownership/test/current-admission.test.ts) compares roles across long and short histories.
- [`post-event.test.ts`](../../../../tests/integration/models/usage/test/post-event.test.ts) checks late usage, retries, concurrent calls and period resets.
- [Personal plan commands](../../../../tests/integration/models/chatgpt/test/personal-plan-route.test.ts) check the signed member and saved
  membership. Invalid replies block a send. Bad usage alone leaves an offer available.
- [`chatgpt-link.test.ts`](../../../../tests/integration/models/chatgpt/test/chatgpt-link.test.ts) checks account linking and keeps usage private to the linked member.
- [`chatgpt-renewal.test.ts`](../../../../tests/integration/models/chatgpt/test/chatgpt-renewal.test.ts) checks renewal, the chat creator's plan
  confirmation and the requester's model access. It checks Stop and competing payment decisions.
  Disconnecting during renewal stops a pending send. Signing in again also stops it after
  the budget log records permission to send, even if both tokens and their expiry match.
  The new link survives a restart and the organisation cannot pay for that turn.
  A single-use rotation can outlast the turn's access check. The expired check blocks the
  send and a fresh operation finds the renewed grant. Removing the member blocks the save.
  Tests change membership or advance the clock during the final grant read. They also
  simulate time spent checking Memory references after the final permission check. Tests
  set the event store’s clock ahead of and behind the process clock. A send can start just
  before the deadline, and a disconnect can finish while the reply is pending.
  Older encrypted grants still work after a restart and keep their consent across renewals.
  After a lost reply and a restart, the same turn cannot switch to organisation payment or
  send again. A signed request returns the development model's answer and identifies the
  personal payer. A turn bound to a managed provider refuses the personal request.
  The organisation needs its own key and budget to authorise that turn. A second member
  cannot start another paid call once reported spending reaches the monthly limit.
  After a provider returns HTTP 429, only a confirmed limit gives the member a Manage usage
  link. The tests check that private errors stay out of replies and logs and that a restart
  cannot turn the refusal into an organisation charge.
- [`model-request.test.ts`](../../../../tests/integration/models/codex/test/model-request.test.ts) checks which local tool calls are allowed
  and how a personal request carries a tool result without changing the organisation's output limit.
  It checks that nested JSON reaches the tool unchanged and that a direct caller
  cannot supply a value that JSON cannot represent.
- [Gateway usage checks](../../../../tests/integration/models/gateway/test/README.md) cover writer changes and private input
  during audit replay. [The suite](../../../../tests/integration/models/gateway/test/gateway.test.ts) owns startup, timeouts and shutdown.
- [Gateway ports](../../../../tests/integration/models/delivery/test/ports.test.ts) confirm that a new process cannot use another test’s
  readiness reply to claim a listener it failed to open.
- [Gateway delivery](../../../../tests/integration/models/delivery/test/gateway-delivery.test.ts) uses the local child process to
  check replacement, observation and replay across Tools and Models.
- [The Tools renderer](../../../tools/gateway/delivery/test/gateway-renderer.test.ts) checks the personal route, headers
  and usage reporting at startup and after a catalogue change.
- [Failed decisions](../../../../tests/integration/models/refusals/test/decision-error.test.ts) check private reasons against safe gateway replies.
- [Tool permission routes](../../decisions/turn-claims/test/tool-permission-route.test.ts) check that the selected server
  and connection match the unmodified request path, including for a personal account.
- [Internal routes](../../../../tests/integration/models/decision-commands/test/decision-internal.test.ts) check saved event references and safe refusals.
  They also check rejected commands and draining pending replies before shutdown.
- [Personal key verification](../../../tools/credentials/registration/test/identity.test.ts) checks the tool review
  and the account metadata. [Gateway tests](../../../../apps/agent-gateway/test/credentials/README.md)
  check the request and reply.
- [Private requests](../../decision-request/test/README.md) check the byte limit, encoding and ambiguous keys.
- [Dispatch start](../../../../tests/integration/models/mcp/test/dispatch-start.test.ts) checks that two sockets share a
  single attempt and a fresh issuer rejects old permits. Only the caller that
  saved a new start can send the request or record a refusal against it.
- [Dispatch evidence](../../../tools/dispatch/test/observation.test.ts) distinguishes an unsent request from an uncertain reply.
- [Memory policy](../../../../tests/integration/models/memory/test/memory-policy.test.ts) compares a local read with a received
  Recall and checks that the policy lookup makes no HTTP request.
- [`mcp-dispatch.test.ts`](../../../../tests/integration/models/mcp/test/mcp-dispatch.test.ts) checks whether a tool call can proceed.
- [Personal delivery](../../../../tests/integration/models/mcp/test/mcp-personal-deadline.test.ts) checks that an expired permission
  stops the credential and the request body before either reaches the tool.
  A successful call or a lost reply records one result against the approved request.
- [fixtures](../../../../tests/fixtures/models-mcp/test/README.md) holds sample requests from a specific Codex version.
- [Models request fixtures](../../../../tests/fixtures/models-requests/test/README.md) set up private chat, plan linking,
  turn checks and signed requests. They serve only tests and start no production services.

## How it connects

Developers run these tests against the models code to find out whether a change has weakened
account selection or credential access.

The tests in this folder exercise the [main implementation](../src/README.md),
including account selection and credential access. They share
scenarios with other suites through the [test fixtures](../../../../tests/fixtures/README.md).
Peer package suites live beside their own libraries in
[Model routing](../../routing/README.md), [Model requests](../../requests/README.md),
[Model access](../../access/README.md),
[Provider lifecycle changes](../../providers/changes/README.md),
[Provider registry](../../providers/registry/README.md),
[Provider draining and turn admission](../../providers/turns/README.md),
[ChatGPT sign-in and renewal](../../chatgpt/sign-in/README.md),
[Personal plan linking and replies](../../chatgpt/link/README.md),
[Plan offers and usage](../../chatgpt/plan/README.md),
[Personal plan client](../../chatgpt/client/README.md) and Computer's
[Private turn callers](../../../computers/private-callers/README.md).

Tests for [conversation history](../../decisions/conversation/README.md),
[approval records](../../../tools/approval-record/README.md),
[gateway publication](../../../tools/gateway/publication/README.md) and
[tool policy](../../../tools/mcp/policy/README.md) also live with their owners.
The packages under `models/decisions` own the unit checks for refusals, outbound access during
a turn and tool permission routes.
The [budget actor](../../../budgets/actor/README.md) keeps the root budget and root stop tests.
[Reconciliation](../../../budgets/reconciliation/README.md) keeps the accounting and charge review tests.

Use the [protocol
tests](../../../protocol/connection/checks/test/README.md) for browser message formats. Check the package guide for
integration service requirements.

See the [models guide](../README.md) for the wider context.

See the [detailed guide](README.robot.md) for test dependencies, timing and verification records.

## How to run or test it

Run this example from the repository root to check the related usage suite.

```sh
nice -n 10 npm test -- tests/integration/models/usage/test/post-event.test.ts
```
