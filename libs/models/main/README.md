# Models

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Models

**Answering a member's message**

Check access and hold money → **Release credentials and dispatch permitted tool calls** → Record the outcome

## What this is

When an assistant uses a connected tool, the call needs permission and may need a private
credential. This library handles permitted calls and credential release together, so a
credential is released only for the request and account that were checked. The
[permission handler](../decisions/handler/README.md) decides whether a call may go ahead.
Other libraries supply the rules for tools, saved memories and web destinations.

## Where it fits

Agent Gateway asks Approver for permission before it forwards the assistant's request.
Approver uses the permission handler to decide. Agent Gateway then uses this library to send
a permitted tool call. Conversations uses [Model decisions](../decisions/README.md) to
prepare a turn.

```mermaid
flowchart LR
  gateway["Agent Gateway<br/>agent requests"] -->|asks for permission| approver["apps/approver<br/>private listener"]
  approver -.-> handler["libs/models/decisions/handler<br/>permission handler"]
  handler -.-> checks["libs/models/decisions<br/>turn, payer and access checks"]
  gateway -.->|after permission| models["libs/models/main<br/>credential release and dispatch"]
  conversations["libs/conversations<br/>turn preparation"] -.-> checks
  handler -.-> access["Authz, People and Tools<br/>membership, accounts and consent"]
  models -.-> access
  owner["apps/budget<br/>budget writer"] -.-> budgets["libs/budgets<br/>holds, limits and charges"]
  handler -.-> budgets
  models -.-> history["libs/events, libs/event-store and libs/projections<br/>receipts and usage"]
  models -.-> secrets["libs/secrets<br/>provider credentials"]
```

### Business logic

The [permission handler](../decisions/handler/README.md) makes this decision before Agent
Gateway uses Models to send a tool call.

```mermaid
flowchart TD
  decision{"Do access and budget checks pass?"} -->|Yes| yesPath["Allow the request"]
  decision -->|No| noPath["Refuse the request"]
```

- A paid call goes ahead only after current membership, model access and the payer are
  checked and money is held.
- Reported usage is charged once even if the job repeats, while an uncertain charge stays
  open for review.
- A tool call follows the reviewed definition, the organisation's rules and the member's
  choice, and any approval covers that one call once.
- Losing access stops forwarded web traffic, and a memory the assistant can no longer use
  causes the call to be refused.
- Personal plans can be tested with a simulated provider in development, while live chat
  still uses the organisation's provider.

<details>
<summary>Technical details</summary>

This package supplies credential release and tool dispatch for the
[Models domain](../README.md). Agent Gateway uses the dispatch code after permission is given.
The [permission handler](../decisions/handler/README.md) uses
[Model decisions](../decisions/README.md) to check the turn, payer and access behind each
request. The [listener types](../decisions/contracts/README.md) describe its settings and handles.
The [command contracts](../decisions/commands/README.md) define the accepted fields and caller
identity for private commands. [Gateway service commands](../gateway/service-commands/README.md)
covers Agent Gateway's own signed commands.
[Conversation evidence](../decisions/conversation/README.md) supplies checked events or
summaries for decisions about the payer and past approvals. Only apps start HTTP listeners.
[Conversations](../../conversations/admission/main/src/admission.ts) uses Model decisions to
prepare chat turns. Use the [package exports](package.json) to load only the module you need,
such as credential release or tool dispatch. The welcome flow in `libs/agents` uses the same
identity for the member's personal assistant.

The [computer proxy](../../../apps/computer/src/gateway/proxy.ts) has no dependency on this
package. It takes its model route and gateway request from the
[routing rules](../routing/src/routing.ts) in [Model routing](../routing/README.md)
(`@opencrane/models-routing`). Computer's own
[Private turn callers](../../computers/private-callers/README.md) package issues and matches
short-lived credentials for a private turn.

Peer packages handle related work. [Model requests](../requests/README.md) checks streaming
requests before admission, and [Model access](../access/README.md) keeps access lists up to
date. [Providers](../providers/README.md) covers provider changes and draining, while
[Provider verification](../providers/verification/README.md) owns the connection check routes
and their permission handling. [ChatGPT](../chatgpt/README.md) covers personal plan sign-in,
linking, offers, signed commands and simulated replies. [Gateway routes](../gateway/routes/README.md)
builds the provider and web relay routes for Agent Gateway. [Gateway runtime](../gateway/runtime/README.md)
checks the selected binary, writes its private configuration, returns a launch command and
handles usage reports. Only [Agent Gateway](../../../apps/agent-gateway/src/README.md) starts the process.

The [private launcher](../../../infra/dev-stack/private-services.ts) runs
[Approver](../../../apps/approver/README.md) alongside the
[budget writer](../../../apps/budget/README.md). Each app owns its startup code. The
[models process](../../../apps/server/src/models-main.ts) hosts ordinary permission checks
and the budget writer. It starts [AgentGateway](../../../GLOSSARY.md#agentgateway-ai-gateway),
which asks for permission before forwarding an assistant's request.
For a permitted connection to an outside site, the host supplied by
[Agent Gateway](../../../apps/agent-gateway/src/README.md) starts the network listener. The
[network relay](../../isolation/network/relay/README.md) manages permits, closes connections
when access ends and recovers receipts after an interrupted save.
[Ops workers](../../../apps/ops/src/worker.ts) send saved usage reports back for
the writer to settle, meaning it replaces the amount held with the final charge.
[Request checks](../decision-request/README.md) preserve the original text of each signed command.
[Decision audit](../decision-audit/README.md) saves the outcome before a caller can use a permit.
[Limit changes](../../budgets/limits/README.md) checks signed administrator requests and the
writer lease. [Budget choices](../../budgets/choices/README.md) checks whether a chosen group
or assistant can still receive a limit.
[Spending limits](../../budgets/ceilings/README.md) checks each retry against the saved change.
[Stopped turns](../../budgets/stopped-turns/README.md) finds turns funded by a stopped budget
and records their stop requests. [Budget stops](../../budgets/stops/README.md) checks whether
delegated work still belongs to the run that pays for it.
[Spending pages](../spending/pages/README.md) read the tables from
[Budget accounting](../../budgets/accounting/README.md).
[Model usage](../../events/models/usage/README.md) checks the token counts on each report.

NATS JetStream holds the events that decide what was allowed and charged.
PostgreSQL holds read tables that workers can rebuild. [People](../../people/README.md)
checks membership and access to shared side chats.
[Secrets](../../secrets/README.md) keeps provider keys out of the event history.
[Tool approval records](../../events/tools/approvals/README.md) tell the card reader
what a member decided or why the approval was cancelled.
[Tool approvals](../../tools/approvals/README.md) uses the rebuilt approval record when a
member asks what happened to a call.
[Tool credential records](../../events/tools/credentials/README.md) identify the request and account.
[Personal key connections](../../tools/credentials/bearer/README.md) handles changes to a
member's saved key. [Profile history](../../tools/credentials/history/README.md) and
[profile checks](../../tools/credentials/profiles/README.md) support replacing a key and
saving a personal account.
[Recorded facts](../../memory/recorded-facts/README.md) checks whether a
revision supplied to the assistant can still be used for this call.
[Memory](../../memory/tools/README.md) verifies signed requests from the
[local sender](../../tools/local/README.md) after the permission handler checks access.
Only the [remote sender](../../tools/remote/README.md) can attach a personal key.
It waits for HTTPS to verify the site while the permission is still valid.

</details>

## What it is responsible for

- Release a tool credential after checking the saved decision and account.
- Supply the code Agent Gateway uses to dispatch a permitted call after the reviewed tool, any
  one-use approval and the personal account have been checked.
  [Tool permits](../../tools/mcp/dispatch/README.md) checks the permit request, allows a single
  start and keeps the later records.
- Ask [Authz](../../authz/tools/src/mcp-position.ts) to check for changes before
  releasing a tool credential or sending a call.
- Supply [company credential release](src/routine-company-release.ts) for existing routines only.

The [permission handler](../decisions/handler/README.md) and the linked packages own the
checks and supporting work below.
- Use [turn claims](../decisions/turn-claims/README.md) to match a signed turn token to its
  spending allocation.
- Use [turn activity](../decisions/activity/README.md) to check the current turn, its requester
  and their access.
- Use [model admission](../decisions/model-admission/README.md) to match a model call to its
  turn, payer and saved personal plan steps.
- Ask [provider policy](../providers/policy/README.md) whether the provider and model are still
  available for the call.
- Use [account choice](../../tools/credentials/choice/README.md) to check whether a member's
  selected tool account is ready for the turn.
- Use [company account checks](../../tools/credentials/company/README.md) before deciding
  whether to release a shared account's credential.
- Check [assistant consent](../../tools/credentials/consent/README.md) before releasing a personal key.
- Use earlier [prices](../pricing/src/pricing.ts) for calls made before a model was retired.
- Check the [run's allowance](../../budgets/root/README.md) and ask the
  [budget actor](../../budgets/actor/README.md) to hold money before paid work.
- Use [personal tool checks](../decisions/personal-tools/README.md) to check the signed selection
  and turn before dispatch.
- Use [tool preparation](../decisions/tool-preparation/README.md) to recheck the member and
  assistant before a personal tool call. Neither check alone can authorise dispatch.
- Use the [preparation types](../../tools/credentials/personal-preparation/README.md) to describe a
  member's request, selected connection and the checks needed before releasing the credential.
  The types perform no checks and grant no access.
- Use [tool policy](../../tools/mcp/policy/README.md) and
  [personal permissions](../../tools/personal-permissions/README.md) to apply the member's
  choice within the administrator's limits.
- Use [approval decisions](../../tools/approval-decisions/README.md) to show approval cards,
  verify the deciding member and record the decision and permit use.
- Use the [approval record](../../tools/approval-record/README.md) and
  [withdrawal checks](../../tools/approval-withdrawal/README.md) to keep or close a pending
  tool request.
- Check [operator settings](../../tools/credentials/oauth/src/oauth-configuration.ts) before using a saved tool account.
- Use the same [endpoint](../../tools/credentials/registration/src/server.ts), [scope](../../tools/credentials/oauth/src/oauth-configuration.ts)
  and [renewal checks](../../tools/credentials/oauth/src/oauth-refresh-fold.ts) with
  [Tools](../../tools/accounts/README.md).
- Use [memory checks](../decisions/memory/README.md) to refuse a call that relies on a memory
  the assistant can no longer use.
- Use [web access checks](../decisions/egress/README.md) to check the destination and active turn
  before the [network relay](../../isolation/network/relay/README.md) carries a connection.
- Use [ChatGPT](../chatgpt/README.md) for personal plan requests and the simulated provider
  used in development.
- Use [gateway publication](../../tools/gateway/publication/README.md) to confirm that a call
  matches a published route. That library also prepares settings before
  [Tools](../../tools/gateway/README.md) delivers them.

## Processes it handles

1. **A member asks the assistant a question.** The server finds the model and payer.
   The [decision handler](../decisions/handler/src/decision.ts) calls the turn checks and asks the
   [budget writer](../../budgets/actor/src/actor.ts) to hold money before a paid call. If a limit
   prevents the hold, the gateway cannot send the request.
2. **The provider reports usage.** The [gateway reader](../gateway/runtime/src/gateway.ts)
   records the report, including reports that arrive while the gateway stops.
   A [background job](../../budgets/writer/src/settlement-handler.ts)
   sends the event ID to [Budget](../../../apps/budget/README.md).
   Budget checks the saved amount and charges once even if the job repeats.
   An uncertain charge stays available in
   [Charge review](../../budgets/reconciliation/README.md), which checks
   [who may review or resolve it](../../budgets/reconciliation/src/effect-access.ts).
3. **An assistant needs a tool.** The assistant asks through Agent Gateway. The
   [permission handler](../decisions/handler/README.md) calls the checks for the reviewed
   definition, the organisation's rules and the member's choice. If approval is needed, only
   that call can use the answer, and only once. Agent Gateway uses this library to send the
   call after permission is given.
4. **A member tests a personal plan.** A simulated provider can test the linked
   account in development. Live chat still uses the organisation's provider.

## How to run or test it

Run all three commands from the repository root. The routing test belongs to
[Model routing](../routing/README.md). Open the
[Codex suite](../../../tests/integration/models/codex/README.md) for
`model-request.test.ts` and the
[usage suite](../../../tests/integration/models/usage/README.md) for
`reconcile.test.ts`. For settlement tests, set `PG_TEST_URL` to a disposable
PostgreSQL database and follow the
[test service setup](README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w libs/models/main
nice -n 10 npx vitest run libs/models/routing/test/routing.test.ts tests/integration/models/codex/test/model-request.test.ts
nice -n 10 npx vitest run tests/integration/models/usage/test/reconcile.test.ts
```

To look up the model for a chat message without starting a paid call, call
[Model routing](../routing/README.md).

```ts
import { modelForTask } from '@opencrane/models-routing';

const model = modelForTask('chat_turn');
```

## Where to read more

- [Models and spending](../../../docs/architecture/areas.md#models-and-spending) maps the domain.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) describes what each application does.
- [Why requests pass through AgentGateway](../../../docs/adr/0002-gateway-agentgateway.md) explains the gateway choice.
- [Why JetStream keeps the event log](../../../docs/adr/0001-event-store-nats-jetstream.md) explains replay.
- [Source guide](src/README.md) traces credential release and tool dispatch.
- [Contracts and settings](README.robot.md) cover prices, checks and tests.
- [Permission handling](../decisions/README.robot.md) gives the technical details of permission requests.
- The technical guides for [providers](../providers/README.robot.md), [ChatGPT](../chatgpt/README.robot.md) and [budgets](../../budgets/README.robot.md) include complete examples.
