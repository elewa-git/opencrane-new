# Dependency graphs

For current imports, see the [workspace graph](workspaces.md).
Run `npm run docs:workspaces` to update it from the npm manifests.
The [graph tests](../../scripts/workspace-graph.test.mjs) check the saved result.

These graphs describe the [starting revision](https://github.com/elewa-git/opencrane-new/tree/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc).
See the [domain guide](areas.md) for the owners, the [backend plan](../../ARCHITECTURE.md#backend-migration)
for the proposed split and the [file map](backend-moves.csv) for individual files.
The [prerequisite graph](../../ARCHITECTURE.md#migration-order-and-proof) and
[phased plan](migration-plan.md) show how to move callers and libraries in order.

## Workspace dependencies

Each row lists the direct OpenCrane packages in that workspace's `package.json`
`dependencies` at `d26d2f6dd`. The diagram groups the seven libraries shared by Server
and Ops. A package declaration does not tell us which operations a running process calls.

```mermaid
flowchart LR
  web["Web"] --> protocol["Protocol"]
  server["Server"] --> protocol
  server --> both["auth, authz, event-store, events,<br/>models, observability, projections"]
  ops["Ops"] --> both
  ops --> handlers["Handlers"]
```

| Package | Direct dependencies under `libs/` |
| --- | --- |
| `apps/computer` | `events`, `models` |
| `apps/demo-mcp` | `events` |
| `apps/ops` | `auth`, `authz`, `event-store`, `events`, `handlers`, `models`, `observability`, `projections` |
| `apps/server` | `auth`, `authz`, `event-store`, `events`, `models`, `observability`, `projections`, `protocol` |
| `apps/web` | `protocol` |
| `libs/auth` | `event-store`, `events` |
| `libs/authz` | `event-store`, `events`, `handlers`, `observability`, `projections` |
| `libs/event-store` | `events` |
| `libs/events` | None |
| `libs/handlers` | `event-store`, `events`, `observability`, `projections` |
| `libs/models` | `auth`, `authz`, `event-store`, `events`, `handlers`, `observability`, `projections`, `protocol` |
| `libs/observability` | None |
| `libs/projections` | `event-store`, `events`, `observability`, `protocol` |
| `libs/protocol` | `events` |

## Backend imports

These arrows show specific imports at the starting revision. Use them to decide which
code has to move together. The [application responsibilities](../../ARCHITECTURE.md#application-responsibilities)
and [proposed backend files](../../ARCHITECTURE.md#proposed-application-files) describe the target.

### Server imports seven times from Ops

The boxes on the left group files under `apps/server/src/chat/`. Each file has one
recorded dependency on another app. Retire those entries from the
[dependency baseline](../../.dependency-cruiser-known-violations.json) as the callers move.

```mermaid
flowchart LR
  start["bridge.ts, bridge-opening.ts, start.ts"] -->|SandboxClient| kube["Ops · kubernetes.ts"]
  resume["bridge-conversation.ts, routine-wake.ts"] -->|resumeComputer| lifecycle["Ops · lifecycle.ts"]
  reads["bridge-poll.ts, close-cleanup.ts"] -->|history| lifecycle
```

All seven imports have moved. [Isolation](../../libs/isolation/README.md) supplies
the workload client. [Computers](../../libs/computers/README.md) supplies both
resume and the existing history reader. Server still holds live connections and
cancels them. Narrowing the two history reads is a separate change.

### How the model process reaches the upload routes

At `d26d2f6dd`, every file below lived in `apps/server/src/`. Moving
`models-main.ts` alone would have brought public HTTP routes into Decisions.

```mermaid
flowchart TB
  main["models-main.ts"] --> child["chat/child-start.ts"]
  child --> turn["chat/turns.ts"]
  turn -->|agentSessionData and ReportRejected| reports["chat/reports.ts"]
  reports --> artifacts["files/artifacts.ts"]
  artifacts -->|shared upload operations| routes["files/routes.ts"]
```

The [file submission operation](../../libs/files/submission/src/upload.ts) now
serves all three callers. They share the checks for a repeated upload. Only the
HTTP handler registers a route. Server starts a worker for each inspection.
Only that worker imports [the document parser](../../libs/files/inspection/src/types-worker.ts).
Chat also takes the private provider settings
from [Models](../../libs/models/chatgpt/client/src/verification-options.types.ts).

```mermaid
flowchart LR
  model["Private model process"] --> start["Computers · side chat start"]
  start --> turn["Computers · turn command"]
  turn --> admission["Conversations · admission"]
  admission --> session["Conversations · assistant session"]
  reports["Server · reports"] --> session
  reports --> artefacts
  routes["Server · file routes"] --> upload["Files · submission"]
  artefacts["Server · assistant files"] --> upload
  screenshots["Server · screenshots"] --> upload
  upload -->|calls supplied inspector| worker["Server · inspection worker"]
  worker --> parser["Files · inspection"]
  upload --> failures["Files · shared refusals"]
  upload -->|calls supplied scanner| scan["Files · scanning"]
  probe["Installer · readiness check"] --> scan
  scan --> failures
  delivery["Files · delivery"] --> failures
  storage["Files · storage"] --> failures
  chat["Server · chat options"] --> settings["Private verification settings"]
  providers["Server · provider routes"] --> settings
```

`npm run lint:deps` follows runtime and type imports from `models-main.ts`.
It rejects any path to a Server file ending in `routes.ts`, including an
indirect path through a library. The private listeners still run together.

### Why tool accounts reach the budget writer

These callers in `libs/models/src/` import event helpers through the budget actor.
The actor re-exports helpers from two other files.

```mermaid
flowchart LR
  approvals["approvals.ts"] --> actor["actor.ts"]
  accounts["bearer-connections.ts"] --> actor
  oauth["oauth-start.ts"] --> actor
  actor -->|envelope| migration["budget-migration.ts"]
  actor -->|history| history["event-history.ts"]
```

The callers now import `envelope` and `history` directly from
[Event Store](../../libs/event-store/README.md). The [default payer migration](../../libs/budgets/ceilings/src/budget-migration.ts)
now belongs to Budgets. Conversations decides how a recorded closure affects a session.

### Why operator commands need the same handler list as workers

Three callers in `apps/ops/src/` depend on the set of enabled handlers. The dispatcher
starts them and reserves database capacity. Upgrades need the same names.

```mermaid
flowchart LR
  worker["worker.ts"] --> names["dispatcher-handlers.ts"]
  worker --> pools["dispatcher-database.ts"]
  pools --> names
  upgrades["upgrade-handlers.ts"] --> names
```

Move the list into `libs/handlers` before the applications separate. Keep the two pools
in Dispatcher. Update the development launcher's direct import of the list as well.

## Allowed library imports

Each library may import only public exports of earlier packages. Check the
whole package graph as well as file cycles, including type imports. A question
in the [domain examples](domain-dependencies.csv) can point the other way.
The app then supplies an answer or operation.

1. [Certificate issuer](../../libs/secrets/certificates/README.md),
   Events, [turn endings](../../libs/conversations/turns/README.md), Observability, Protocol, Event Store, Auth
2. Projections, Handlers, Authz and [saved routine approval](../../libs/routines/company-approval/README.md)
3. Isolation, People, credential storage (`libs/secrets/main`),
   recorded Memory facts (`libs/memory/recorded-facts`),
   [signed Memory requests](../../libs/memory/tools/README.md),
   [Memory operation logs](../../libs/memory/operations/README.md), shared Memory (`libs/memory/main`),
   [personal account checks and writes](../../libs/tools/credentials/profiles/README.md),
   [personal account consent](../../libs/tools/credentials/consent/README.md),
   [OAuth settings and renewal checks](../../libs/tools/credentials/oauth/README.md),
   [personal profile history](../../libs/tools/credentials/history/README.md),
   [tool review](../../libs/tools/review/README.md),
   [connection registration](../../libs/tools/credentials/registration/README.md),
   [personal account selection](../../libs/tools/credentials/selection/README.md),
   [personal tool request types](../../libs/tools/credentials/personal-preparation/README.md),
   bearer and company credentials, account choice,
   [company release for routines](../../libs/tools/credentials/routine-release/README.md),
   [credential release checks](../../libs/tools/credentials/release/README.md),
   catalogue authority, gateway publication,
   MCP policy, approval records and withdrawals, then tool checks
   (`libs/tools/dispatch`, `libs/tools/local` and `libs/tools/remote`)
4. [Model pricing](../../libs/models/pricing/README.md),
   [private request checks](../../libs/models/decision-request/README.md),
   [refusal audits](../../libs/models/decision-audit/README.md),
   [decision commands](../../libs/models/decisions/commands/README.md),
   [conversation checks](../../libs/models/decisions/conversation/README.md),
   [provider registration](../../libs/models/providers/registry/README.md),
   budget reservations and replay, [active provider turns](../../libs/models/providers/turns/README.md),
   the remaining [Budgets](../../libs/budgets/README.md) packages,
   [MCP dispatch records](../../libs/tools/mcp/dispatch/README.md),
   [personal tool permissions](../../libs/tools/personal-permissions/README.md),
   [tool approvals](../../libs/tools/approval-decisions/README.md), then the other Models packages
5. Remaining Conversations packages, [tool discovery](../../libs/tools/discovery/README.md),
   Agents, Computers, Files, remaining Tools packages, Admin
6. Memory History, [change access](../../libs/memory/change-access/README.md)
   and Recall. [Command recovery](../../libs/memory/command-recovery/README.md)
   and [write admission](../../libs/memory/write-admission/README.md) also
   come before Changes. [Agent evidence](../../libs/memory/agent-evidence/README.md)
   uses Recall to verify the turn. [Tool writes](../../libs/memory/tool-writes/README.md)
   uses those checks and the save command from Changes.
   [Cleanup](../../libs/memory/cleanup/README.md) uses Projections and the
   handler queue independently of Changes.
   [Maintenance](../../libs/memory/maintenance/README.md) uses Models
   and the History conflict check for nightly settings.
   [Nightly history](../../libs/memory/maintenance-history/README.md)
   uses History and Projections to read the earlier choices.
   [Initial delivery](../../libs/memory/initial-delivery/README.md) uses Models
   and History to check the first private input for a turn.
   [Turn privacy](../../libs/memory/turn-privacy/README.md) checks the saved turn,
   later revisions and current grants without importing Changes or Recall.
   Changes reads saved settings
   receipts from Maintenance. Scheduling routines remains switched off.

The certificate issuer uses only Node file and path operations. The caller supplies
the OpenSSL launcher. NATS setup can sign its peers without loading stored
account credentials. The issuer cannot import the event store or another library.

Models checks whether a completion, failure or Stop request ended the turn
before it admits further work. The turn reader imports only Events and the
validation library. It cannot start a conversation, contact a provider or
import Models. Models cannot load conversation commands through this reader.

The budget writer needs the original tariff to check a late charge. A payer
change can carry a signed command. Neither the price list nor the request
reader needs a budget or access to the model provider. Budget replay can
therefore check a charge without loading a provider or starting a writer.
Keep these imports one way, including imports used only for types.

Protocol needs Events. Projections needs Protocol and Observability. Handlers
needs Projections. These edges explain the extra positions in the order.
Keep every library in dependency-cruiser's public entry point rules.

Models and Accounts share the checks that identify a member's saved profile.
The profile writer can check current membership and confirm an append. It cannot
import its callers, read a credential or start sign-in.

Models checks the member's saved assistant list before releasing a personal tool key.
The consent check depends only on event contracts and the event store.
Models and Tools share checks on the operator's OAuth settings, publication
revision and saved renewal history. The shared package cannot start sign-in,
refresh a token or import the account commands.
Personal profile history uses both the account comparisons and OAuth checks to
rebuild one profile from recorded events. The caller supplies the history and
checks access. Rebuilding a profile cannot call Models or an account command.
Tool review checks saved choices and prepares the list of published tools.
Both Models and the catalogue need that list. Keep review independent of
Models, account selection, the catalogue worker and approval workflows.
Only Agent Gateway may reach the [MCP sender](../../libs/tools/mcp/sender/README.md),
the [personal credential broker](../../libs/tools/credentials/broker/README.md)
or the code that sends [local](../../libs/tools/local/README.md) and
[remote](../../libs/tools/remote/README.md) requests.
Approver uses the permit operations. It cannot send a tool request.
These packages run without a gateway process or permission store. They cannot
import Models or the later Tools packages. Catalogue publication and approval
checks depend on Models. Importing either back into Models would make each
side depend on the other.

The [catalogue agent](../../libs/agents/catalogue/README.md) chooses the next page
and asks Gateway to fetch it. Tool Discovery checks replies and cannot import
Agents or the catalogue worker. Only Gateway's [installation worker](../../apps/agent-gateway/src/discovery/install-worker.ts)
and [refresh worker](../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts)
may use the [HTTPS transport](../../libs/tools/discovery/src/remote.ts) in production.
Isolated tests exercise it in Tool Discovery and the local development stack.

Only Approver may import the [catalogue decision](../../libs/tools/catalogue-approval/src/decision.ts)
in production. Gateway checks the [request and reply](../../libs/tools/catalogue-approval/src/reference.ts)
and keeps the remote address and page cursor. A decision covers one catalogue
read and gives no permission to run a tool.

While Gateway and Approver share one private process, only the
[launcher](../../infra/dev-stack/private-gateway.ts) may import the
[Approver callback](../../apps/approver/src/permissions/catalogue.ts).
The two Gateway workers share a [page check](../../apps/agent-gateway/src/discovery/approval.ts).
When the services run in separate processes, replace this single local
binding with the authenticated Approver entry. Keep the page check inside
Gateway. Neither service needs to import the other service's source.

Models and Conversations can check the facts recorded for a turn before
a call. The recorded facts package cannot import either caller or another
Memory package. Shared Memory may read recorded facts, but it cannot import
Models or Conversations. History and Recall need Conversations to check whether a member
can read a source message. A dependency from Models to either of those
packages would bring turn admission back into its own checks.

## Infrastructure

At the baseline 14 non-test files in `infra/package` import statically from
`infra/dev-stack`. `qualification-signin.mjs:20–29` adds a dynamic import.
Package owns shared settings, installation, inventory, boot and health checks.
Development owns local slots, fixtures and local overrides. Make both use the
same deployment readers and keep infrastructure under the import checks.

| Product source under `apps/` | Current script dependency | Destination |
| --- | --- | --- |
| `computer/src/entrypoint.ts:21`, `computer/src/bridge.ts:25`, `server/src/main.ts:28` | `service-protection.ts` | Isolation |
| `server/src/models-main.ts:10`, `server/src/chat/personal-memory-tools.ts:5` | `deployment.ts` | Shared deployment readiness reader |

Track launches separately from imports. Check `infra/package/bootstrap.ts:336,370`,
`chart/templates/model-qualification.yaml:26`, `bootstrap-imports.mjs:34–36`,
both image definitions and [the deployment plan](migration-plan.md#6-five-service-deployments).

## Domain dependencies

An arrow points from the caller to the area that owns an answer. The
[decision list](domain-dependencies.csv) preserves the 44 examples from the OpenCrane
structure v2 map, including the subdomains and links to the code. The diagrams group
those examples into 36 directed pairs across 14 areas. Labels give one reason for each
arrow. Other connections may exist.

In the list, **Call** means the caller asks for the answer. **Direct** means the caller
reads another area's facts itself. **Mixed** means it does both. Start by examining the
direct and mixed cases for rules that have more than one implementation.

### Scheduling a run

Routines owns the schedule. A routine agent is a shared agent selected for one run.

```mermaid
flowchart LR
  routines["Routines"] -->|agent settings| agents["Agents"]
  routines -->|owner| people["People and access"]
  routines -->|prepared turn| conversations["Conversations"]
  routines -->|turn to stop| computers["Computers"]
  routines -->|right to act| permission["Permission"]
  routines -->|missed occurrence| record["Record"]
```

### Opening a conversation

Conversations asks several areas what a turn can use. The checks in the other
direction appear in the next diagram.

```mermaid
flowchart LR
  conversations["Conversations"] -->|membership| people["People and access"]
  conversations -->|read or post| permission["Permission"]
  conversations -->|computer identity| identity["Identity"]
  conversations -->|chosen provider| models["Models and spending"]
  conversations -->|facts for the turn| memory["Memory"]
  conversations -->|permitted account| tools["Tools and accounts"]
```

### Using a model or saved memory

A model call needs the payer for the conversation. Memory needs the session's
capabilities. The calling app can pass these facts to the two libraries.

```mermaid
flowchart LR
  models["Models and spending"] -->|payer| conversations["Conversations"]
  models -->|computer| identity["Identity"]
  models -->|model grants| people["People and access"]
  models -->|budget decision| record["Record"]
  memory["Memory"] -->|session capabilities| conversations
  memory -->|organisation session| identity
  memory -->|right to correct| permission["Permission"]
```

### Sharing a file

Files needs the session, agent and membership facts. Agents also uses membership
when creating an agent for a group.

```mermaid
flowchart TB
  files["Files"] -->|upload and delivery| conversations["Conversations"]
  files -->|agent ownership| agents["Agents"]
  files -->|team membership| people["People and access"]
  files -->|storage credential| secrets["Secrets"]
  agents -->|creator| people
  agents -->|save creation| record["Record"]
  people -->|applied changes| permission["Permission"]
```

### Using a computer

Computers chooses the allowed destinations. Isolation uses that decision when
enforcing the connection rules.

```mermaid
flowchart LR
  computers["Computers"] -->|resume computer| isolation["Isolation"]
  isolation -->|allowed destinations| computers
  computers -->|desktop control| permission["Permission"]
  computers -->|member| people["People and access"]
  computers -->|save policy change| record["Record"]
```

### Using a tool account

Tools selects the account. Secrets needs that selection when releasing a credential.
As with Computers and Isolation, the two questions are different. Keep imports acyclic.

```mermaid
flowchart LR
  tools["Tools and accounts"] -->|organisation session| identity["Identity"]
  tools -->|account owner| people["People and access"]
  tools -->|use a credential| secrets["Secrets"]
  secrets -->|selected account| tools
  tools -->|save approval| record["Record"]
```

## Updating the maps

Keep the baseline revision with its evidence. To refresh it, compare the workspace
table with the internal `dependencies` in each app and library manifest. Follow each
domain decision to its caller and record the new file and line in the list. Draw one
arrow per distinct caller and owner pair, preserving the direction. Update the revision,
counts and related diagrams together. Put proposed changes in the [plan](../../ARCHITECTURE.md)
until the code implements them.
