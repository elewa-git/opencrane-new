# Models and spending

## What this is

Models decides which AI service an assistant can use and who pays for it.
A member may be able to open a chat even when the group paying for it has
reached its spending limit. [Budget replay](../budgets/replay/README.md) checks
the saved holds and charges. Each paid request needs both permission and
enough money left in the budget.

## Where it fits

[Models and spending](../../docs/architecture/areas.md#models-and-spending)
connects a chat to a provider. [Pricing](pricing/README.md) supplies the model
list and the tariff used for an earlier reservation or a new call.
[Shutdown](lifecycle/README.md) lets the gateway finish saving work before the silo releases storage.
[Private requests](decision-request/README.md) check the incoming bytes before a route uses them.
[Decision audit](decision-audit/README.md) saves each permission outcome before a permit is released.
The [spending report](spending/README.md) [page readers](spending/pages/README.md)
use [signed cursors](spending/cursors/README.md) to keep the same filters on later pages.
[Conversations](../conversations/main/src/turns/admission.ts)
checks whether a turn can start. The [computer proxy](../../apps/computer/src/gateway/proxy.ts)
uses the task to choose a model. Both import the [main package](main/README.md),
which supplies the selection, access and spending rules.

The [models process](../../apps/server/src/models-main.ts) runs the private
decision service and the code that updates budgets. AgentGateway asks that
service before forwarding a request. The history in NATS JetStream records
which calls were allowed and charged. Workers can rebuild the spending
tables in PostgreSQL from those events.

```mermaid
flowchart LR
  chat["apps/server<br/>chat and reports"] -.-> models["libs/models<br/>selection and spending"]
  proxy["apps/computer<br/>assistant request routing"] -.-> models
  gateway["AgentGateway<br/>request forwarding"] -->|asks for permission| service["apps/server<br/>private models process"]
  service -.-> models
  chat -.-> pages["Spending reports<br/>pages and cursors"]
  pages -.-> models
  models -.-> people["libs/people<br/>membership and groups"]
  models -.-> secrets["libs/secrets<br/>provider credentials"]
  models -.-> store["libs/event-store<br/>requests and charges"]
```

## What it is responsible for

- Choose a model for a chat, a summary or another supported task.
- Check the member, the assistant and the person or group paying for the work.
- Reserve money before a paid request leaves the installation.
- Replace the reservation with the reported charge and flag uncertain costs for review.

## Processes it handles

1. **A member asks a question.** The decision service checks the model and
   reserves part of the budget. The gateway can then send the request to
   the provider.
2. **The budget runs out.** If the reservation would exceed the limit, the
   gateway cannot forward the request. Choosing an available model alone
   gives the assistant no spending authority.
3. **A usage report arrives twice.** An [Ops worker](../../apps/ops/src/worker.ts)
   sends the saved report identifier to the budget writer. Repeating that
   work cannot charge the member twice for the same report.

## How to run or test it

Run from the repository root. The [routing tests](main/test/routing.test.ts)
check model choices and rejection of unknown tasks without a provider account.

```sh
nice -n 10 npm run typecheck -w @opencrane/models
nice -n 10 npx vitest run libs/models/main/test/routing.test.ts
```

Look up the model for a summary. This only reads the routing rules and
incurs no charge.

```ts
import { modelForTask } from '@opencrane/models/routing';

const summaryModel = modelForTask('summary');
```

## Where to read more

- [Why requests pass through AgentGateway](../../docs/adr/0002-gateway-agentgateway.md) explains the gateway choice.
- [Budget and provider contracts](main/README.robot.md) cover prices and recovery.
- [Conversations](../conversations/README.md) explains how a chat records a refused turn.
