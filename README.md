# OpenCrane 2

OpenCrane gives people at work AI assistants with their own computers. An assistant can
read a document, run code, look up information in a company system and ask for approval
before making a change. People can follow the work in chat, see the assistant's screen
and pick up the conversation later.

Each organisation runs a private installation called a [silo](GLOSSARY.md#silo).
It chooses which models, websites, tools and accounts its assistants may use, who can
use them and how much they can spend. Each assistant has an isolated computer with
files that survive a restart. A team can share an assistant and its computer.

[Try it locally](#try-it-locally) · [Architecture](#architecture) · [Repository map](#layers-and-folders) · [Glossary](GLOSSARY.md)

![An assistant summarises quarterly revenue and attaches a board pack and meeting notes in chat](docs/product/assistant-workspace.png)

*In this example, the assistant reads a PDF and returns two files. The Activity
tab shows what it did. The screenshots in this guide use sample data.*

## What people can do

| Who | What they can do |
| --- | --- |
| Members | Chat with colleagues or assistants, upload files, ask questions about a PDF, and follow replies as they arrive. |
| Teams | Work in a group conversation or open a private session with a shared assistant. Membership and conversation rules determine who can see each exchange. |
| People using Memory | When enabled, review what a personal assistant remembers, ask it to recall a fact, correct it or forget it. |
| Owners and administrators | Invite people, manage groups and ownership, connect model providers, review tools, set access rules and track spending. |
| Operators | Run the installation, inspect its history, back up data and rebuild the tables and permissions used by the application. |

Administrators can see which integrations are ready, which account each one uses
and how many of its tools an assistant can call.

![The Integrations page lists customer orders, a team calendar, shared documents and demo quotes](docs/product/integrations.png)

## From a request to a result

> Check quote DEMO-001. Ask me before moving delivery to the afternoon.

The [demo tool server](tests/fixtures/demo-mcp/README.md) provides a sample quote so
developers can exercise this workflow without contacting a supplier.

1. **Start in chat.** The member signs in and sends the request. Server checks access,
   saves the message and passes the work to the assistant's computer. A background
   worker starts the computer if it is asleep.
2. **Look up the quote.** The assistant uses a model to interpret the request. It
   calls the quote tool through Agent Gateway. The organisation can allow lookups
   while requiring approval for changes.
3. **Review the change.** With the change tool set to **Ask**, the member sees the
   proposed action in chat. Approval is good for one use with those exact arguments.
   Changing the quote or the requested slot needs a new decision.
4. **Return the result.** Agent Gateway sends the permitted request, adding the
   account credential if needed. The assistant reports the outcome in chat. The
   history records the decision and the budget writer accounts for model usage.

The approval card shows exactly what will change and where the request will go.

![The member can allow one change to the afternoon slot on quote DEMO-001 or deny it](docs/product/delivery-approval.png)

A **Block** rule prevents the call. An **Allow** rule skips the approval prompt,
but the member still needs access to the tool and the selected account.

## Architecture

The web application is where people work. The assistant runs inside a separate
computer. Agent Gateway is the only service that sends requests to tools using the
[Model Context Protocol (MCP)](GLOSSARY.md#mcp-server-tool-server).

```mermaid
flowchart TB
  web["Web · Angular"] <-->|Chat, files and progress| server["Server · Public API"]
  server -->|Sign-in and access| identity["Zitadel and OpenFGA"]
  server <-->|Work and results| computer["Assistant computer · Codex"]
  server -->|Scan and store uploads| files["ClamAV and MinIO"]
  computer -->|Model and tool requests| gateway["Agent Gateway"]
  gateway <-->|Request and decision| approver["Approver"]
  approver -->|Check spending| budget["Budget writer"]
  gateway -->|Approved model calls| models["Model providers"]
  gateway -->|Approved actions| tools["MCP servers"]
```

**The computer does the work.** Codex runs local commands and works with files in
an isolated Kubernetes workload. Server delivers scanned uploads and checks access
while a member watches the screen. Supervised web requests go through the gateway,
where the organisation can restrict destinations.

**Approver decides and Agent Gateway sends.** Server handles settings and records
people's approvals. Approver checks the current permissions for a particular call.
Only the gateway can use the approved credential to send that call. The assistant
never receives the saved key.

**One writer accounts for spending in each silo.** It checks limits before paid
work and records reported usage once. A reply can take spending over a limit.
New paid calls pause when recorded charges reach the limit.

These are responsibilities in the code. In the current installation, the private
Models process still hosts the budget writer and general permission checks.
The website still uses Server for administration, although a separate Admin API
listener exists. See the [running processes](ARCHITECTURE.md#where-the-code-runs-today)
and the [planned cluster](docs/architecture/target.md) for deployment details.

### How history and recovery work

OpenCrane saves each change as an [event](GLOSSARY.md#event). A message, a change
in membership and a tool approval each have a place in the silo's event log.
The log is the source of truth for these changes.

```mermaid
flowchart LR
  writers["Server and other writers"] -->|Save changes| log[("NATS JetStream")]
  log -->|New events| jobs["Dispatcher"]
  jobs -->|Start or pause| computers["Assistant computers"]
  log -->|Saved events| projector["Projector"]
  projector --> tables[("PostgreSQL read tables")]
  jobs -->|Apply access changes| permissions["OpenFGA permissions"]
  ops["Ops"] -.->|Rebuild views| projector
  ops -.->|Rebuild permissions| permissions
```

The dispatcher starts work and applies access changes as events arrive. The projector builds the
views that let people open a chat or check spending without reading its entire
history. Operators can replay the log to rebuild these views and permissions.
Replay does not repeat tool calls or restart old jobs. Uploaded files and computer
disks need their own backups.

Read the [event catalogue](docs/architecture/events.md) to see what each event
changes, or follow the [domain map](docs/architecture/areas.md) to find the code
that makes a decision.

## Try it locally

Start with the [developer machine setup](infra/devbox/README.md) and the
[development stack guide](infra/dev-stack/README.md). The stack uses Docker,
Kubernetes and Node.js 22. It includes test sign-in, a stand-in model and sample
tools so you can try a conversation without a paid provider account.

For a first check, send a message, wait for a reply and reload the page. The
reply should still be there. Then try an upload or an action that asks for approval.

Run these commands from the repository root to install dependencies and check the source.

```sh
nice -n 10 npm ci
nice -n 10 npm run quality
```

### What works today

The development stack supports sign-in, chat, files, model and tool settings,
approvals and spending controls. Live desktop viewing can be unreliable under load.
Interactive takeover, general browser access and some tool installations still
need testing on a fresh installation. Scheduled routines are switched off.
The [Helm package](infra/package/README.md) is an installation trial.

## Layers and folders

| Layer | Where to start |
| --- | --- |
| Browser app | [Web](apps/web/README.md) contains the Angular screens, chat and organisation settings. |
| Back end | [Server](apps/server/README.md) handles public requests. [Admin API](apps/admin-api/README.md) handles permission settings. |
| Models, tools and spending | [Agent Gateway](apps/agent-gateway/README.md), [Approver](apps/approver/README.md) and [Budget](apps/budget/README.md) handle calls, permission decisions and charges. |
| Assistant computers | [Computer](apps/computer/README.md) builds the isolated workspace and connects Codex to Server. |
| Background workers | [Ops](apps/ops/README.md) runs jobs, updates views and provides recovery commands. |
| Event core | [Events](libs/events/README.md), [event store](libs/event-store/README.md), [projections](libs/projections/README.md) and [handlers](libs/handlers/README.md) define, save and react to changes. |
| Shared libraries | [Libraries](libs/README.md) own domain rules and [protocols](libs/protocol/README.md) shared across applications. |
| Infrastructure | [Infrastructure](infra/README.md) contains the development environment, service configuration and installation package. |
| Tests | [Tests](tests/README.md) covers integration suites and shared test servers. |
| Developer tools | [Scripts](scripts/README.md), [tools](tools/README.md) and [workflows](.github/workflows) run checks and support development. |
| Design notes | [Documentation](docs) covers the product, [architecture](docs/architecture) and [design decisions](docs/adr/README.md). |
| Release notes | [Changes](changes/unreleased) collects entries for the [changelog](CHANGELOG.md). |
| Early experiments | [Spikes](spikes/README.md) documents the experiments behind the design. |
| Review material | [Output](output) holds working notes from repository reviews. |

See the [application guide](apps/README.md) for entry points, the [current plan](plan.md)
for remaining work and the [engineering standard](docs/process/standards.md) for contributing.

## Licence

OpenCrane is licensed under the [GNU AGPL v3.0 or later](LICENSE).
Silo applications use OSI-approved components and operating system packages come
from Debian main. See the [licence rules](AGENTS.md#licences).
