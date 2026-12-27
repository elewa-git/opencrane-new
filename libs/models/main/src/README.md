# Model and tool access

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Models](../README.md) › Model and tool access

**Answering a member's message**

Check access and payer → **Release credentials and dispatch permitted tool calls** → Account for the usage

A reply can involve a paid model, a connected tool and a saved memory, each with its own
permission. This folder supplies the code that releases credentials and sends permitted tool
requests. Keeping these steps together ties each credential to the request and account that
were checked. The [permission handler](../../decisions/handler/README.md) decides whether a call
may go ahead, and nearby packages check access and payment.

## What it is responsible for

Check the saved decision, account and tool route before releasing a credential or sending a call.
The [permission handler](../../decisions/handler/README.md) checks access, approvals, tool
permissions and payer first.
[Gateway runtime](../../gateway/runtime/README.md) handles usage reports for settlement.
[People](../../../people/README.md) checks membership and access to shared side chats.
[Secrets](../../../secrets/README.md) stores private credentials.

## Main files

Links without a leading `../` stay in this folder. Other links lead to related packages and apps.

- [Model routing](../../routing/README.md) is a peer package that selects the task's
  model and prepares its gateway request. Peer packages also cover
  [model requests](../../requests/README.md), [model access](../../access/README.md),
  [provider lifecycle changes](../../providers/changes/README.md),
  [provider registry](../../providers/registry/README.md) and
  [provider draining and turn admission](../../providers/turns/README.md).
  [Pricing](../../pricing/README.md) supplies model prices.
- [Listener types](../../decisions/contracts/README.md) describe the private listener's settings
  and handles. [Gateway service commands](../../gateway/service-commands/README.md) covers Agent
  Gateway's own signed commands. [Gateway runtime](../../gateway/runtime/README.md) checks the gateway binary,
  writes its private configuration and handles usage reports.
  [Provider policy](../../providers/policy/README.md) checks whether the
  provider and model are still available for a call.
- [The private listener](../../../../apps/approver/src/main.ts) passes each gateway request
  to [decision.ts](../../decisions/handler/src/decision.ts). It verifies the turn, prepares any private context
  and checks access before allowing a call. [Personal tool checks](../../decisions/personal-tools/src/personal-tool-context.ts)
  can ask Gateway to renew a sign-in and check the selected account without
  reading a delivery key. The [preparation types](../../../tools/credentials/personal-preparation/README.md)
  describe the request, selected connection and checks needed before release.
  They perform no checks and grant no access. The [audit](../../decision-audit/README.md)
  keeps the saved outcome and request ID together, even if the reply fails.
- [Model admission](../../decisions/model-admission/README.md) uses
  [decision-context.ts](../../decisions/model-admission/src/decision-context.ts) to match a model call to
  its turn, payer and saved personal plan steps. It reads the
  [verified credentials](../../decisions/turn-claims/src/decision-context.types.ts).
- [Approval checks](../../../tools/approval-withdrawal/src/approval-invalidation.ts) in Tools use the [saved request and conversation](../../../tools/approval-withdrawal/src/approval-invalidation.types.ts)
  to decide whether consent still covers a tool call.
  [Approval decisions](../../../tools/approval-decisions/README.md) shows approval cards, verifies the
  deciding member and records the decision and permit use.
- [Personal tool permissions](../../../tools/personal-permissions/README.md) applies the member's tool
  choice within the administrator's limits. [Tool preparation](../../decisions/tool-preparation/README.md)
  rechecks the member and assistant before permitting a personal tool call. Preparing access
  alone cannot authorise dispatch.
- [Tool requests](../../../tools/mcp/dispatch/src/mcp-dispatch-request.ts) consume each permit once and check
  the deadline and client connection again before sending.
  [Tool permits](../../../tools/mcp/dispatch/README.md) owns these checks, the request and reply types
  and the saved records. Agent Gateway uses the code in this folder to send the request.
- [Tool dispatch](mcp-dispatch.ts) checks the route and selects the
  [local sender](../../../tools/local/README.md) or the [remote sender](../../../tools/remote/README.md).
- [Credential release](credential-release.ts) reads the saved evidence and calls
  [Tools](../../../tools/credentials/release/README.md) to check the decision and
  account. [Personal delivery](personal-mcp-dispatch.ts) binds the checked request
  to the [broker](credential-broker.ts), which can release a credential once.
  The [remote adapter](../../../tools/remote/src/exchange.ts) receives that credential
  only when the request has an outcome recorder and is ready to send.
  [Company credential release](routine-company-release.ts) supports existing routines only.
- [Native call checks](../../decisions/native-delegation/src/native-call-check.ts) match the authenticated Computer and
  signed turn to the original delegation. The [turn and reservation inputs](../../decisions/native-delegation/src/native-call.types.ts)
  keep the original deadline separate from the request bytes and permit. Computer's own
  [Private turn callers](../../../computers/private-callers/README.md) package issues
  and matches short-lived credentials for each private turn.
- In [Budgets](../../../budgets/README.md), [spending limits](../../../budgets/limits/README.md) checks
  signed administrator requests and the writer lease before a limit changes.
  [Stopped turns](../../../budgets/stopped-turns/README.md) finds turns funded by a stopped budget and
  records their stop requests.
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
  and its sources are still usable. [Memory access](../../decisions/memory/README.md) checks the member's
  right to use loaded notes and saves the receipts for prepared reads. Its
  `@opencrane/models-decisions-memory/request` export prepares a Memory request. Preparing a
  request does not give permission to send a tool call.
- [Personal ChatGPT plans](../../chatgpt/README.md) still use a simulated provider.
  [Account routes](../../chatgpt/account-routes/README.md) handles signed requests to link or confirm a plan.
  [Stand-in replies](../../chatgpt/stand-in-replies/README.md) streams a checked reply to the member's
  Computer. Peer packages cover
  [ChatGPT sign-in and renewal](../../chatgpt/sign-in/README.md),
  [personal plan linking and replies](../../chatgpt/link/README.md),
  [plan offers and usage](../../chatgpt/plan/README.md) and
  [the personal plan client](../../chatgpt/client/README.md).

## How it connects

Agent Gateway uses this code to send tool requests after permission is given.
[Approver](../../../../apps/approver/README.md) uses the
[permission handler](../../decisions/handler/README.md) to check requests from Agent Gateway.
Conversations uses [Model decisions](../../decisions/README.md) to prepare a turn.
Ops sends saved usage reports back so Budget can settle the charge.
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
The [decisions technical guide](../../decisions/README.robot.md) covers permission requests.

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
