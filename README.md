# OpenCrane 2

**Working with an AI assistant at your company**

Sign in through the company → **Send a request to an assigned assistant** → See the reply if the checks pass

## What this is

Staff often want AI help with everyday work, such as reading a PDF or looking up an order.
With OpenCrane, a member can ask an assistant assigned to them, which may be personal or
shared with a group. Companies need access controls because an assistant can read private
files, act through tools and spend money. Each customer has a private installation, called a
silo, which keeps its data apart from other customers' data.

## Where it fits

This repository holds all of OpenCrane's code: the website, the server, the background
workers, the recipe for each assistant's computer, and the code they share. On the
[dev stack](GLOSSARY.md#dev-stack), most services run directly on the developer's
machine or in Docker [containers](GLOSSARY.md#container-and-pod). The assistant computers run in
[Kubernetes](GLOSSARY.md#kubernetes), a system that runs and looks after containers.
The [planned cluster design](docs/architecture/target.md) describes the intended
customer installation.

### Business logic

```mermaid
flowchart TD
  decision{"Have recorded charges reached the limit?"} -->|Yes| yesPath["Pause new paid calls"]
  decision -->|No| noPath["Continue to the other checks"]
```

- A member can join without a personal assistant, and different members can share a group
  assistant.

<details>
<summary>Technical details</summary>

OpenCrane lets a company give its members personal or shared AI assistants, each with a
separate computer and kept under company control. The assistant can read files, browse, run code and use
approved tools. The company chooses the [models](GLOSSARY.md#model-and-model-provider),
[tool rules](GLOSSARY.md#tool-rule-allow-ask-block), approvals and [budgets](GLOSSARY.md#budget).
Each customer's private installation is called a [silo](GLOSSARY.md#silo).

People use the website, and the website talks to the server. The server saves
every change as an [event](GLOSSARY.md#event) in the [event log](GLOSSARY.md#event-log-event-store),
the one true record. Background workers copy those events into [read tables](GLOSSARY.md#read-table-projection)
so screens load fast. They also start each assistant's [computer](GLOSSARY.md#computer)
when it is needed. A personal assistant has one computer across its chats. A
[shared group assistant](GLOSSARY.md#shared-assistant-group-assistant) also has one
computer, shared by the members who use it.

</details>

### Layers and folders

Start with the guides to [applications](apps/README.md), [libraries](libs/README.md),
[infrastructure](infra/README.md), [tools](tools/README.md) and
[repository checks](scripts/README.md). Each one points to the code and tests it covers.

The table shows each folder, its layer and what it does. The
[event core](GLOSSARY.md#event-core) is the shared code that records changes and
builds data from them. [Tool servers](GLOSSARY.md#mcp-server-tool-server) are small
programs that give assistants named actions, such as looking up an order. They use
MCP, a shared standard for describing and calling tools.

| Layer | Folder | What it does |
| --- | --- | --- |
| Browser app | [apps/web](apps/web/README.md) | Sign in, chat, watch the assistant's screen and manage organisation settings. |
| Back end | [apps/server](apps/server/README.md) | Check access, record changes and send work to computers. It also sends signed budget and settings commands to Agent Gateway. |
| Administration | [apps/admin-api](apps/admin-api/README.md) | Lets owners and administrators review and change permissions for models, tools and websites. Its own listener can serve these settings while Server is offline. The live web app still uses Server. |
| AI and tool gateway | [apps/agent-gateway](apps/agent-gateway/README.md) | Receive AI and tool calls from assistants, ask for permission and forward approved calls. It keeps tool keys away from assistants and works with [agentgateway](GLOSSARY.md#agentgateway-ai-gateway), the AI gateway. |
| Permission checks | [apps/approver](apps/approver/README.md) | Decide whether a call may go ahead. It checks the saved connection details and never receives the key. |
| Spending control | [apps/budget](apps/budget/README.md) | Record charges and enforce spending limits through a single writer. That writer still shares the private [models process](GLOSSARY.md#models-process) with everyday permission checks. |
| Tool test fixture | [tests/fixtures/demo-mcp](tests/fixtures/demo-mcp/README.md) | Test reading a sample quote and changing its delivery slot, with optional account checks. |
| Background workers | [apps/ops](apps/ops/README.md) | Keep the read tables and permissions up to date, start and pause computers, and rebuild data from the event log. |
| Assistant computers | [apps/computer](apps/computer/README.md) | Build each assistant's isolated computer, where [Codex](GLOSSARY.md#codex), the AI agent, does the work. |
| Event core | [libs/events](libs/events/README.md) | Define each kind of event and the data it carries. |
| Event core | [libs/event-store](libs/event-store/README.md) | Save changes in the event log and read them in order. |
| Event core | [libs/projections](libs/projections/README.md) | Turn events into read tables in PostgreSQL, the database. |
| Event core | [libs/handlers](libs/handlers/README.md) | Run background work in response to events. |
| Shared libraries | [libs/protocol](libs/protocol/README.md) | Define the messages the website and server share. |
| Shared libraries | [libs/auth](libs/auth/README.md) | Handle sign-in, keep people signed in, and issue short-lived [passes](GLOSSARY.md#access-token) that prove who is asking. |
| Shared libraries | [libs/authz](libs/authz/README.md) | Check and update who may do what, using OpenFGA, the permissions service. |
| Shared libraries | [libs/computers](libs/computers/README.md) | Manage assistant computers and handle desktop views and screenshots. |
| Shared libraries | [libs/isolation](libs/isolation/README.md) | Check network destinations, manage computers and stop personal tool servers. |
| Shared libraries | [libs/models](libs/models/README.md) | Choose models and check budgets, tool rules and approvals through the AI gateway. |
| Shared libraries | [libs/observability](libs/observability/README.md) | Write logs that leave out private data, and optional traces that follow one request across services. |
| Infrastructure | [infra/devbox](infra/devbox/README.md) | Set up a fresh Ubuntu developer machine. |
| Infrastructure | [infra/dev-stack](infra/dev-stack/README.md) | Start a developer copy of OpenCrane and check it from start to finish. |
| Infrastructure | [infra/nats](infra/nats/README.md) | Configure [NATS JetStream](GLOSSARY.md#nats), the service that keeps and carries events. |
| Infrastructure | [infra/clamav](infra/clamav/README.md) | Run the virus scanner for uploads. |
| Infrastructure | [infra/odoo](infra/odoo/README.md) | Check account permissions on sample sales orders in a separate copy of Odoo Community. |
| Infrastructure | [infra/package](infra/package/README.md) | Try an OpenCrane install with Helm on a spare dev stack, ahead of the customer installer. |
| Developer tools | [tools/fleet](tools/fleet/README.md) | Help the AI coding agents run tasks, and check that no passwords or keys are committed. |
| Developer tools | [scripts](scripts) | Run repository checks, capture screenshots and download tools. |
| Design notes | [docs](docs) | Describe the product, architecture, decisions and intended screens. |
| Early experiments | [spikes](spikes) | Keep the experiments that tested the main design choices. |

### Today's system

Arrows show calls made while the system runs. Storage and file services share one
box, and sign-in and permissions share another.

```mermaid
flowchart LR
  web["apps/web<br/>website"] -->|requests| server["apps/server<br/>web-facing server"]
  server -->|sign-in and access| access["Zitadel + OpenFGA<br/>sign-in and permissions"]
  server -->|stores and reads| data["NATS, PostgreSQL, MinIO + ClamAV<br/>events, tables and files"]
  server -->|sends chat turns| computer["apps/computer<br/>agents on computers"]
  server -->|signed admin and settings commands| gateway["Agent Gateway<br/>checks and forwards calls"]
  computer -->|AI and MCP calls, supervised HTTPS web requests| gateway
  gateway -->|approved AI calls| models["AI providers<br/>models"]
  gateway -->|approved tool calls| tools["MCP servers<br/>reviewed tools"]
  subgraph privateProcess["Shared private process today"]
    approver["Approver<br/>permission checks"]
    budget["Budget<br/>single spending writer"]
  end
  approver -.->|permission decisions| gateway
  approver -->|checks spending| budget
  approver -->|checks permissions| access
  budget -->|records budget events| data
  workers["apps/ops<br/>background workers"] -->|reads and saves data| data
  workers -->|send saved event references| budget
  workers -->|updates permissions| access
  workers -->|starts and pauses computers| computer
```

NATS JetStream keeps the event log, the lasting record of each change. PostgreSQL,
the database, holds read tables: copies of the events arranged so screens load quickly.
Workers can throw them away and rebuild them from the log.
Background workers update the tables and permissions from new events, and start or
pause computers as needed.
OpenFGA answers permission questions. [Zitadel](GLOSSARY.md#zitadel-sign-in-service)
handles company sign-in.
MinIO stores files, and ClamAV scans them for viruses.
Agents send every AI model call and every call to reviewed,
[published](GLOSSARY.md#publication) MCP tools through Agent Gateway. The gateway asks for
permission before it forwards a call to the AI provider or the selected tool server.
Members can also be offered approved tools that need account credentials, when the tool is
available, the member has permission and a suitable connection is set up. The gateway adds
the credential to the approved call, so the agent never receives it. Local shell and
file tools run inside the computer. The supervised `opencrane-web` shell command
fetches HTTPS through the gateway, which checks the organisation’s optional domain
list. Other shell commands still cannot open network sockets. Tests can use a
fake model provider.

## What it is responsible for

- Give personal and shared group assistants one computer each, with files that survive restarts.
- Save every change, such as a new member or a chat message, as an event, and build the tables the screens read from those events.
- Check who may read conversations, use models and tools, or see a computer's screen.
- Count reported AI usage once. A reply can take spending over the limit.
  New paid calls pause once recorded charges reach it.
- Ask the person for approval when a tool rule says Ask, and let that approval cover only that exact action.
- Scan uploaded files before the assistant can use them.
- Keep passwords and keys out of computers, and give computers only access passes (tokens) that expire quickly.

### What works today

The dev stack supports company sign-in, personal chat, streamed replies, file uploads,
PDF reading, screenshots and live viewing. Group chats and private sessions with
shared group assistants are also available. Admins can register tool servers, set tool
rules and set monthly budgets in organisation settings. Admins can connect a model
provider, check its key and choose which models people may use in Models & providers.
Owners and admins manage members, groups, invitations and ownership in People & groups.
In My tools, the Odoo shortcut shows matching entries in the organisation’s catalogue.
If there are no matches, members can request an integration. An admin must review and
publish a separate MCP server and grant access before members can use its tools.
People can see, save and forget their own [memory facts](GLOSSARY.md#memory-fact) in
chat when the private installation is configured for Memory. With Memory switched on, a
member can also use the Recall, Remember, Correct and Forget tools in their own personal
assistant chat. Groups can own facts too, with current membership and grants checked.

Live viewing still fails sometimes when the system is busy. Three things still need
work: starting every tool server reliably, letting a person take control of the
assistant's screen, and letting a browser window fetch pages through the
gateway. Each must also be proven on a fresh installation. Some file previews and
browsers have not been tried on real devices.
Read the [changelog](CHANGELOG.md) for current limits.

Not built yet:

- A customer installer using [Helm](GLOSSARY.md#helm); the local package is an installation trial.
- Using the Recall, Remember, Correct and Forget tools from a shared team chat.
- Using a person’s own Odoo permissions when their assistant calls a tool.
- Completing scheduled assistant work and handing a conversation to another assistant. Parts exist, but the full product journeys still need to be connected and proven.

## Processes it handles

### Ask an assistant for work

1. A person signs in with their company account through Zitadel and opens the website.
   The server checks that they are signed in and belong to this company.
2. The person sends a message to their assistant. The server saves it as an event.
   Background work wakes the assistant's computer if it is asleep. The server then passes
   the message to the [bridge](GLOSSARY.md#bridge), the small program on the computer
   that hands work to Codex and reports progress.
3. The assistant calls an AI model from its computer through Agent Gateway. The gateway
   asks Approver whether the call is allowed. The Budget writer in the private
   [models process](GLOSSARY.md#models-process) checks whether recorded spending has
   reached a limit. The gateway reports usage after the reply. Calls to reviewed MCP tools
   take the same route. Each tool has a [rule](GLOSSARY.md#tool-rule-allow-ask-block) of
   Allow, Ask or Block, which is checked before the call is forwarded.
4. If the tool's rule is Ask, the action waits in the chat until the person approves
   it. The assistant then tries again. The approval works once, and only for exactly
   the action the person approved.
5. The person reads the reply as it arrives. The bridge sends progress to the server,
   which saves it as events and streams it to the website. Workers update the read
   tables. The Budget writer charges the real cost of each model call, using what the    gateway
reports the call used. Approver gives permission but does not record charges.

### Use a file or watch the screen

A person uploads a file in chat. The server scans it with ClamAV, stores it in MinIO,
then sends it to the computer. The computer gets the file, but never the keys to the
file store.

A person opens the live viewer from a conversation. The server checks their access and
forwards screen updates from the computer. It keeps checking access while the viewer
is open.

### Manage or rebuild the installation

An admin or owner manages tool rules, monthly budgets, model providers, people and
groups in organisation settings.

An operator, the person who runs the installation, can rebuild read tables or
permissions. The tools in `apps/ops` read the event log again from the start. This
works because the saved events are the one true record, and everything else is a copy
built from them.

## How to run or test it

Use Node 22. Install dependencies and run the repository checks at lower CPU priority:

```sh
nice -n 10 npm ci
nice -n 10 npm run lint
```

Typed lint shares one TypeScript program across Node packages and keeps three for the
website. This avoids loading the same library types in each package.
The dependency check rejects imports between apps and from product source into
`scripts/`. Existing cases are recorded in a baseline that can only shrink.
It also rejects tests that import another application’s source directly;
integration tests use small helpers in the application being tested.

Follow the [dev stack guide](infra/dev-stack/README.md) to set up the required
services and computer cluster. Start the stack once those prerequisites are ready:

```sh
infra/dev-stack/up.sh
```

## Where to read more

- [Glossary](GLOSSARY.md): plain meanings of the words used across the project.
- [Current plan](plan.md): remaining work and recorded decisions.
- [Changelog](CHANGELOG.md): changes people can use and known limits.
- [Repository architecture](ARCHITECTURE.md) shows the dependency graphs and proposed migration.
- [Domains and subdomains](docs/architecture/areas.md) shows who owns each decision and where to find it.
- [Architecture references](docs/architecture) include the event catalogue and the upload API.
- [Planned customer installation](docs/architecture/target.md): parts still to build or prove.
- [Why OpenCrane 2 was redesigned](docs/background/2026-09-30-architecture-thread-brief.md): the architecture review that started this version.
- [Design decisions](docs/adr/README.md): why the main components were chosen.
- [Product contract](docs/product/product-contract.md): the intended user experience.
- [User stories](docs/product/user-stories-workspace-and-conversations.md): the work people need to do.

OpenCrane is licensed under [GNU AGPL v3.0 or later](LICENSE).
Customer installations use only open-source parts under licences approved by the Open
Source Initiative (OSI), and only operating-system packages from Debian's main section.
The [licence rules](AGENTS.md#licences) give the detail.
