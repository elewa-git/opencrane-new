# Model and tool access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Models](../README.md) › Model and tool access

**Answering a member's message**

Choose a model → **Check access and payer** → Account for the usage

A reply can involve a paid model, a connected tool and a saved memory, each with its own
permission. This folder holds the code that decides whether the assistant can make a call
and who pays for it.

## What it is responsible for

Check access, approvals, tool permissions, routes and payer before sending, then pass on usage reports for settlement.
[People](../../../people/README.md) checks membership and access to shared side chats.
[Secrets](../../../secrets/README.md) stores private credentials.

## Main files

- [Model routing](../../routing/README.md) is a peer package that selects the task's
  model and prepares its gateway request. Peer packages also cover
  [model requests](../../requests/README.md), [model access](../../access/README.md),
  [provider lifecycle changes](../../providers/changes/README.md),
  [provider registry](../../providers/registry/README.md) and
  [provider draining and turn admission](../../providers/turns/README.md).
  [Pricing](../../pricing/README.md) supplies model prices.
- [Admission](admission/README.md) checks the actual request, provider route selection
  and the current turn.
- [The private listener](../../../../apps/approver/src/main.ts) passes each gateway request
  to [decision.ts](decision.ts). It verifies the turn, prepares any private context
  and checks access before allowing a call. [Personal tool checks](personal-tool-context.ts)
  can ask Gateway to renew a sign-in and check the selected account without
  reading a delivery key. The [audit](../../decision-audit/README.md)
  keeps the saved outcome and request ID together, even if the reply fails.
- [decision-context.ts](decision-context.ts) checks who pays for this turn using the
  [verified credentials](decision-context.types.ts).
- [Approval checks](../../../tools/approval-withdrawal/src/approval-invalidation.ts) in Tools use the [saved request and conversation](../../../tools/approval-withdrawal/src/approval-invalidation.types.ts)
  to decide whether consent still covers a tool call.
- [Tool requests](mcp-dispatch-request.ts) consume each permit once and check
  the deadline and client connection again before sending.
- [Tool dispatch](mcp-dispatch.ts) checks the route and selects the
  [local sender](../../../tools/local/README.md) or the [remote sender](../../../tools/remote/README.md).
- [Credential release](credential-release.ts) reads the saved evidence and calls
  [Tools](../../../tools/credentials/release/README.md) to check the decision and
  account. [Personal delivery](personal-mcp-dispatch.ts) binds the checked request
  to the [broker](credential-broker.ts), which can release a credential once.
  The [remote adapter](../../../tools/remote/src/exchange.ts) receives that credential
  only when the request has an outcome recorder and is ready to send.
- [Native call checks](native-call-check.ts) match the authenticated Computer and
  signed turn to the original delegation. The [turn and reservation inputs](native-call.types.ts)
  keep the original deadline separate from the request bytes and permit. Computer's own
  [Private turn callers](../../../computers/private-callers/README.md) package issues
  and matches short-lived credentials for each private turn.
- [Spending limits](budgets/README.md) checks limit changes and handles budget stops.
  The [budget actor](../../../budgets/actor/README.md) decides holds and charges, and
  [Reconciliation](../../../budgets/reconciliation/README.md) covers settlement.
- [Key verification](../../../tools/credentials/registration/src/identity.ts) and [sign-in settings](../../../tools/credentials/oauth/src/oauth-configuration.ts)
  supply checks for [account changes](../../../tools/accounts/README.md).
  Bind the [verified account](../../../events/connections/main/src/accounts.ts)
  returned by Gateway to the administrator's reviewed tool and registered address.
- [Personal history](../../../tools/credentials/history/README.md) checks saved generations and closed operations.
- [Profile checks](../../../tools/credentials/profiles/README.md), [server status](../../../tools/credentials/registration/src/server.ts)
  and [selection history](../../../tools/credentials/history/src/selection.ts) identify the account.
  [Selection checks](../../../tools/credentials/choice/src/connection-selection.ts) decide whether it is still available.
  The [selection options](../../../tools/credentials/choice/src/connection-selection.types.ts) describe when to check a tool grant,
  provider settings or a company account. The [company check](../../../tools/credentials/company/src/company-selection.ts)
  verifies the account and its owner before using any of its scopes.
  [Connection positions](../../../tools/credentials/choice/src/connection-positions.ts)
  keep the final personal key check tied to the grants seen before address lookup.
- [Tool policy](../../../tools/mcp/policy/README.md) in Tools checks which tools an assistant may call.
  Its [request checks](../../../tools/mcp/policy/src/mcp.ts) check received messages and read saved permissions.
  A local Memory read can check a thread and scope without making a tool call.
- [Tool review](../../../tools/review/README.md) supplies the reviewed choices
  for [Gateway configuration](../../../tools/gateway/publication/src/gateway-generation.ts).
- [Memory](../../../memory/recorded-facts/src/memory-lineage.ts) checks whether a saved fact
  and its sources are still usable.
- [Personal plan route and stand-in](chatgpt/README.md) covers personal plan route
  selection and simulated personal replies in development. Peer packages cover
  [ChatGPT sign-in and renewal](../../chatgpt/sign-in/README.md),
  [personal plan linking and replies](../../chatgpt/link/README.md),
  [plan offers and usage](../../chatgpt/plan/README.md) and
  [the personal plan client](../../chatgpt/client/README.md).

## How it connects

Conversations uses this code to prepare a turn, and Approver uses it to check requests from
Agent Gateway. Ops sends saved usage reports back so Budget can settle the charge.
Computer uses only the separate [Model routing](../../routing/README.md) and
[Private turn callers](../../../computers/private-callers/README.md) packages for these operations.
It never imports this library.

[Conversations](../../../conversations/admission/main/src/admission.ts) checks the turn.
The active [private process](../../../../apps/server/src/models-main.ts) hosts the permission checks
and the budget writer, and starts the gateway. [Approver](../../../../apps/approver/src/main.ts) and
[Budget](../../../../apps/budget/src/main.ts) own their startup code.
[Ops](../../../../apps/ops/src/worker.ts) sends saved reports for settlement.
A missing report leaves the charge open for review.

See the [detailed guide](README.robot.md) for personal accounts, company accounts and credential handling.

### Business logic

- Each tool permit can be used once, but using it does not prove that the request reached
  its destination.
- The deadline and client connection are checked again before a tool request is sent.
- A personal credential can be released once, after the saved decision and selected account
  have been checked.
- A missing usage report leaves the charge open for review.

## How to run or test it

Run `nice -n 10 npm run typecheck -w libs/models/main` from the repository root.
Use the [test guide](../test/README.md) for service fixtures.
