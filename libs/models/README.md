# Models and spending

[OpenCrane](../../README.md) › [Libraries](../README.md) › Models and spending

**Getting an answer from an assistant**

Member asks a question → **Check permission and reserve money** → Agent Gateway forwards the request

## What this is

Each paid question costs money, so Models checks which AI service may answer and asks the
budget writer to set aside part of the budget before the request leaves the installation.
After the reply, Agent Gateway reports how much was used. The budget writer then works out
the charge from that usage and the price saved with the reservation.

## Where it fits

Agent Gateway sends permission requests to [Approver](../../apps/approver/README.md) and
uses [Budget](../../apps/budget/README.md) for safe spending. Each app owns its startup
code. Ordinary permission checks and the budget writer still run inside the private models
process. An Ops worker passes each saved usage report to the budget writer, which decides
the charge.

```mermaid
flowchart LR
  chat["apps/server<br/>chat and reports"] -.-> models["libs/models<br/>selection and spending"]
  proxy["apps/computer<br/>assistant request routing"] -.-> routing["libs/models/routing<br/>model routes and gateway requests"]
  gateway["AgentGateway<br/>request forwarding"] -->|asks for permission| service["apps/approver<br/>permission requests"]
  service -.-> handler["libs/models/decisions/handler<br/>permission handler"]
  handler -.-> models
  handler -.-> budgets["libs/budgets<br/>holds and charges"]
  chat -.-> pages["Spending reports<br/>pages and cursors"]
  pages -.-> models
  models -.-> people["libs/people<br/>membership and groups"]
  models -.-> secrets["libs/secrets<br/>provider credentials"]
  models -.-> store["libs/event-store<br/>requests and charges"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are permission and budget both confirmed?"} -->|Yes| yesPath["Agent Gateway may forward it"]
  decision -->|No| noPath["Stop before the provider"]
```

- The member, the assistant and the person or group paying are all checked, because choosing
  an available model gives no authority to spend.
- A request stays inside the installation if the money to be set aside would take the budget
  over its limit.
- A reply can cost more than the money set aside, so it can still take spending over the
  allowance.
- Further paid calls pause once recorded charges have reached the limit.
- A usage report that arrives twice is charged once.
- Uncertain costs are flagged for review, and workers can rebuild the spending tables from
  the saved history.

<details>
<summary>Technical details</summary>

Models decides which AI service an assistant can use and who pays for it.
A member may be able to open a chat even when the group paying for it has
reached its spending limit. [Budget replay](../budgets/replay/README.md) checks
the saved holds and charges. Each paid request needs both permission and
enough money left in the budget.

[Models and spending](../../docs/architecture/areas.md#models-and-spending)
connects a chat to a provider. [Pricing](pricing/README.md) supplies the model
list and the tariff used for an earlier reservation or a new call.
[Shutdown](lifecycle/README.md) lets the gateway finish saving work before the silo releases storage.
[Private requests](decision-request/README.md) check the incoming bytes before a route uses them.
[Decision audit](decision-audit/README.md) saves each permission outcome before a permit is released.
The [spending report](spending/README.md) [page readers](spending/pages/README.md)
use [signed cursors](spending/cursors/README.md) to keep the same filters on later pages.
[Conversations](../conversations/admission/main/src/admission.ts) checks whether a turn can
start using [Model decisions](decisions/README.md). [Approver](../../apps/approver/README.md) uses
the [permission handler](decisions/handler/README.md) to check gateway requests.
[Models](main/README.md) supplies credential release and the code Agent Gateway uses to send
permitted tool requests. [Gateway](gateway/README.md) builds the provider and
web relay routes. [Budgets](../budgets/README.md) covers spending limits and requests to stop
spending. Model decisions use
[saved conversation evidence](decisions/conversation/README.md) to check the payer and past
approvals. [Private commands](decisions/commands/README.md) defines the accepted fields and
caller identity for spending and child conversation requests.
[Gateway service commands](gateway/service-commands/README.md) covers Agent Gateway's own signed
commands.
[Budget decisions](../budgets/actor/README.md) covers holds and charges, and
[Charge review](../budgets/reconciliation/README.md) covers uncertain costs.
The [computer proxy](../../apps/computer/src/gateway/proxy.ts) uses
[Model routing](routing/README.md) to choose a model for a task and prepare its gateway
request. [Model requests](requests/README.md) checks incoming streaming
model requests, formats and local tools before admission.
[Model access](access/README.md) records matching model grants as events and keeps
access lists caught up with those changes. Provider administration and draining sit
in [Provider lifecycle changes](providers/changes/README.md),
[Provider registry](providers/registry/README.md) and
[Provider draining and turn admission](providers/turns/README.md).
[Provider verification](providers/verification/README.md) handles connection check requests
and their permissions.
[ChatGPT](chatgpt/README.md) covers personal plans, including [sign-in and renewal](chatgpt/sign-in/README.md),
[Personal plan linking and replies](chatgpt/link/README.md),
[Plan offers and usage](chatgpt/plan/README.md) and
[Personal plan client](chatgpt/client/README.md).
Short-lived credentials for a Computer's private turn belong to Computer's own
[Private turn callers](../computers/private-callers/README.md) package.

The [models process](../../apps/server/src/models-main.ts) runs the private
decision service and the code that updates budgets. AgentGateway asks that
service before forwarding a request. The history in NATS JetStream records
which calls were allowed and charged. Workers can rebuild the spending
tables in PostgreSQL from those events.

</details>

## What it is responsible for

- Choose a model for a chat, a summary or another supported task.
- Check the member, the assistant and the person or group paying for the work.
- Ask the [budget actor](../budgets/actor/README.md) to reserve money before a paid request
  leaves the installation.
- Show recorded charges in [spending reports](spending/README.md).

## Processes it handles

1. **A member asks a question.** The decision service checks the model and
   asks the budget writer to reserve part of the budget. The gateway can then
   send the request to the provider.
2. **The budget runs out.** If the reservation would exceed the limit, the
   gateway cannot forward the request. Choosing an available model alone
   gives the assistant no spending authority.
3. **A usage report arrives twice.** An [Ops worker](../../apps/ops/src/worker.ts)
   sends the saved report identifier to the budget writer. Repeating that
   work cannot charge the member twice for the same report.

## How to run or test it

Run from the repository root. The [routing tests](routing/test/routing.test.ts)
check model choices and rejection of unknown tasks without a provider account.

```sh
nice -n 10 npm run typecheck -w @opencrane/models
nice -n 10 npx vitest run libs/models/routing/test/routing.test.ts
```

Look up the model for a summary. This only reads the routing rules and
incurs no charge.

```ts
import { modelForTask } from '@opencrane/models-routing';

const summaryModel = modelForTask('summary');
```

## Where to read more

- [Why requests pass through AgentGateway](../../docs/adr/0002-gateway-agentgateway.md) explains the gateway choice.
- [Model request contracts](main/README.robot.md) cover prices and recovery.
- The technical guides for [providers](providers/README.robot.md), [ChatGPT](chatgpt/README.robot.md) and [budgets](../budgets/README.robot.md) include complete examples.
- [Conversations](../conversations/README.md) explains how a chat records a refused turn.
