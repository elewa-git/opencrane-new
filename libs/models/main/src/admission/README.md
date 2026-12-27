# Model admission

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Models](../../README.md) › [Model and tool access](../README.md) › Model admission

**Answering a member's message**

Receive the computer's request → **Confirm the turn and payer** → Allow or refuse the call

An assistant's computer must show which conversation it is working for before it can call a
model. This folder holds the signed command checks and the private listener's types.
Nearby packages compare the turn pass with the saved start, find who is paying and check the
separate pass needed for each web destination.

## What it is responsible for

Check signed commands and define the types used by the private listener.
[Gateway runtime](../../../gateway/runtime/README.md) checks the gateway binary, writes its private
configuration and handles usage reports.

[Authz](../../../../authz/turns/src/turn-binding-check.ts) compares the turn with
its saved start and the current computer. The checks use the records supplied by Models.
Keep the original deadline while checking event positions. The
[conversation history library](../../../decisions/conversation/README.md) refuses an attempt
that needs a longer read while one background read catches up.

An assistant that needs the web also needs a pass for one destination.
Check permission again before making the connection and while it stays open.

## Main files

This folder contains [gateway-commands.ts](gateway-commands.ts) and the private listener's
[types](decision-listener.types.ts). Other links lead to related checks and services.

- [Usage reports](../../../gateway/runtime/src/gateway.ts) reach the active writer in file order. The reader
  saves denials and tool evidence in the silo's log. For provider results it
  waits for the configured reporter to confirm delivery. The installed launcher
  uses the [local reporter](../../../../budgets/settlement/README.md).
- [The private listener](../../../../../apps/approver/src/main.ts) accepts requests on this machine
  and closes open connections on shutdown.
- [Private routes](../../../decisions/internal-routes/README.md) return the installation's verification keys
  and check the gateway's final provider permission.
- [Signed commands](gateway-commands.ts) let the Gateway or Budget listener
  use the same member and signature checks for spending limits. They also check signed
  service requests on the private command port.
- [Tool requests](../../../../tools/mcp/dispatch/src/mcp-dispatch-request.ts) consume the permit for one call.
  [Tool permits](../../../../tools/mcp/dispatch/README.md) owns this check and its records. Models sends the request.
- [Refusals](../../../decisions/refusals/src/decision-refusal.ts) choose which reasons are safe to send to the gateway.
- The [private command library](../../../decisions/commands/README.md) takes the computer identity for a
  [child start](../../../decisions/commands/src/decision-child-start.ts) from a signed pass.
  Its [request and reply](../../../decisions/commands/src/decision-operations.types.ts) share the fields of a recorded chat turn.
- [Delegated work](../../../decisions/native-delegation/src/descendant-admission.ts) checks the original turn, access and
  spending allowance. Pass the [caller’s deadline](../../../decisions/native-delegation/src/native-call.types.ts)
  and the original start time if the access check has begun. A saved start alone cannot authorise a call.
- [Turn claims](../../../decisions/turn-claims/README.md) uses
  [turn allocations](../../../decisions/turn-claims/src/turn-allocation.ts) to match the saved admission to the
  payer, turn and recorded budget allowance. Authz checks the origin and any later changes.
- [Model admission](../../../decisions/model-admission/README.md) matches each model call to its turn and payer.
- [Retry checks](../../../decisions/retries/README.md) allow a retry only for the same recorded call while its
  original allowance remains valid.
- [Signed commands](../../../decision-request/src/signed-value.validator.ts) keep the original fields until the
  budget or provider service has checked the signature.
- [Request checks](../../../decision-request/README.md) reject oversized or unreadable input.
- [Private turn callers](../../../../computers/private-callers/README.md) keep a private turn tied to its computer thread.
- [Model access](../../../access/README.md) keeps the [grant lists](../../../access/src/access-projection.ts). They show where
  each permission came from and whether the tables include the latest changes.
- [Grant errors](../../../access/src/access-change-errors.ts) distinguish a conflict from an uncertain change.
- [Provider policy](../../../providers/policy/README.md) checks whether the provider and model are still
  available for the requested call. [Provider verification](../../../providers/verification/README.md)
  owns the connection test and its permission handling.
- [Turn admission](../../../providers/turns/README.md) checks provider pauses and the payer for each turn.
- [Plan offers](../../../chatgpt/plan/README.md) check the account and offer for a personal ChatGPT plan.
  [Personal plan replies](../../../chatgpt/link/README.md) read the provider's reply.
- The [conversation history library](../../../decisions/conversation/README.md) supplies checked events.
  [decision-conversation.ts](../../../decisions/conversation/src/decision-conversation.ts) checks indexed positions against the log.
  [decision-conversation-catchup.ts](../../../decisions/conversation/src/decision-conversation-catchup.ts) shares a pending read.
  [decision-summary.ts](../../../decisions/conversation/src/decision-summary.ts) retains payer facts without keeping message text.
- [decision-turn-token.ts](../../../decisions/turn-claims/src/decision-turn-token.ts) checks turn claims and permitted routes.
- [Gateway publication](../../../../tools/gateway/publication/README.md) belongs to Tools.
  Its [settings](../../../../tools/gateway/publication/src/gateway-generation.ts) keep the reviewed routes together.
  Its [admission checks](../../../../tools/gateway/publication/src/gateway-admission.ts) reject a call when the live routes have changed.
- [Publication](../../../../tools/review/src/publication.ts) identifies the reviewed list.
  [Tool policy](../../../../tools/review/src/choices.ts) supplies the administrator's choices.
- [Gateway settings](../../../gateway/runtime/src/gateway.types.ts) describe which routes the process loads and
  where it records usage. [gateway.ts](../../../gateway/runtime/src/gateway.ts) verifies the binary,
  returns the launch command and reads the usage reports. Only
  [Agent Gateway](../../../../../apps/agent-gateway/src/main.ts) starts the process.
  The last read rejects a truncated report so the writer can flag a failed shutdown.
- [Model requests](../../../requests/README.md) check the model, output limit and tool requests.
  [Request types](../../../requests/src/model-request.types.ts) describe those checked values.
- [response-values.ts](../../../requests/src/response-values.ts) names the provider's answer fields and
  the events the personal plan reader and simulated provider share.
- [Web access checks](../../../decisions/egress/README.md) check the destination and the active turn.
  [egress-capability.ts](../../../decisions/egress/src/egress-capability.ts) issues a pass for the requested destination.
  [egress-admission.ts](../../../decisions/egress/src/egress-admission.ts) checks permission before opening a connection.
  [egress-history.ts](../../../decisions/egress/src/egress-history.ts) reads changes since the previous access check.
- [Gateway routes](../../../gateway/routes/README.md) builds the provider and web relay routes.
  [egress-gateway.ts](../../../gateway/routes/src/egress-gateway.ts) routes requests for passes and connections.
- The [network relay library](../../../../isolation/network/relay/README.md) owns permits, closing and receipt recovery.
  [egress-relay.ts](../../../../isolation/network/relay/src/egress-relay.ts) closes the connection when permission ends.
  [egress-receipt.ts](../../../../isolation/network/relay/src/egress-receipt.ts) records the outcome for one connection.
  [egress-startup.ts](../../../../isolation/network/relay/src/egress-startup.ts) recovers unfinished receipts and stops active relays at shutdown.
- The host supplied by [Agent Gateway](../../../../../apps/agent-gateway/src/README.md) starts the network listener
  and reserves the local port until the permit expires.

## How it connects

The private listener receives requests from Agent Gateway and uses these checks to answer
whether each call may proceed.

The [private launcher](../../../../../infra/dev-stack/private-services.ts) connects the
[budget leader](../../../../../apps/server/src/models-main.ts) to the gateway
and [private listener](../../../../../apps/approver/src/main.ts). The [request handler](../decision.ts)
checks the caller and the turn. PostgreSQL [read tables](../../../../projections/README.md)
point to events. The [event store](../../../../event-store/README.md) supplies
the records to check. If permission ends, an open web connection closes too.

See the [detailed guide](README.robot.md) for turn access, Memory, child requests and web connections.

### Business logic

```mermaid
flowchart TD
  decision{"Does the turn still have permission?"} -->|Yes| yesPath["Allow the checked call"]
  decision -->|No| noPath["Refuse the call"]
```

- The original deadline stays in force, and a conversation that needs a longer read is
  refused while the records catch up.
- Web permission is checked before connecting and while the connection stays open, which
  closes if access ends.
- A saved start alone cannot authorise delegated work.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/decisions/conversation/test/decision-conversation-catchup.test.ts`
from the repository root. This test lives with the
[conversation history library](../../../decisions/conversation/README.md). For web access, use the
[Models test services](../../README.robot.md#run-and-test) and run
`nice -n 10 npx vitest run tests/integration/models/egress/test/egress-admission.test.ts`.
