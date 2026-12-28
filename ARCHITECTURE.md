# OpenCrane repository architecture

A library owns a decision. The applications choose when
to ask for it and what to do with the result. For example, Server accepts a welcome
answer, Agents decides what to record and Dispatcher confirms completion. The website
shows the saved outcome.

| What do you want to find? | Start here |
| --- | --- |
| Who owns a decision? | [The 14 domains and 36 subdomains](docs/architecture/areas.md) and [event owners](docs/architecture/area-map.json) |
| Which packages exist today? | [Current workspaces and direct dependencies](docs/architecture/workspaces.md) |
| Why are some libraries still large? | [Responsibilities, test counts and the order of the remaining splits](docs/architecture/library-reviews.md) |
| Where will a backend file go? | [Server](#server), [Ops](#ops), [Models](#models) or the [file-by-file plan](docs/architecture/backend-moves.csv) |
| Which other areas does a feature need? | [Dependency graphs](docs/architecture/dependencies.md) and [44 examples](docs/architecture/domain-dependencies.csv) |
| Where do screens, stores and contracts go? | [Web application](#web-application) |
| How do we move safely? | [Prerequisite graph](#migration-order-and-proof) and [phased plan](docs/architecture/migration-plan.md) |
| Which rules does CI check? | [Quality checks and review evidence](docs/architecture/quality-checks.md) |
| Where should a reviewer start? | [Review context and open questions](docs/architecture/review-context.md) |

The [system map](README.md) describes the running product. The starting revision is
[`d26d2f6dd`](https://github.com/elewa-git/opencrane-new/tree/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc).
The folders and arrows labelled as proposed show the target. The [delivery plan](plan.md)
still sets the order of work. The [cluster design](docs/architecture/target.md) covers deployment.

## Where the code runs today

The [workspace graph](docs/architecture/workspaces.md) shows package imports.
The diagram below follows three requests through the running processes.
Each library runs inside its caller. An arrow between those libraries and
an app represents a function call.

```mermaid
flowchart LR
  browser["Web · Onboarding stores"] -->|check replies| contracts["Protocol · Onboarding"]
  browser -->|HTTP| server["Server"]
  server -->|save an answer| onboarding["Agents · Personal onboarding"]
  onboarding -->|check welcome commands| contracts
  contracts -->|check chat IDs| events["Events"]
  worker["Ops worker"] -->|confirm an answer| onboarding
  server -->|open a desktop| viewing["Computers · Viewing"]
  viewing -->|check chat access| chat["Conversations"]
  chat -->|check membership| people["People"]
  viewing -->|connect to the selected Pod| computer["Agent computer"]
  server <-->|turns, files and reports| computer
  worker -->|start or pause| lifecycle["Computers · Lifecycle"]
  lifecycle --> isolation["Isolation"]
  isolation -->|manage the Pod| computer
```

Follow the [survey store](apps/web/state/onboarding/survey/survey.store.ts),
[desktop route](apps/server/src/computers/view.ts) or
[worker](apps/ops/src/worker.ts) to see how each request starts.

The [Admin API process](apps/admin-api/src/main.ts) serves permission settings.
The [chart](infra/package/chart/templates/admin-api.yaml) gives it a private
Service and independent replicas. Only Web can reach the listener in the cluster.
Backup pauses every replica and restores its count. Recovery leaves them stopped. The [replica tests](apps/admin-api/test/permission-setter.test.ts)
cover separate sockets sharing one event history and an independent process that
reopens the saved settings after a read-only restart. A saved demotion prevents a
second read or write even if OpenFGA still reports the old role. The installed
routes still run in [Server](apps/server/src/server.ts). The separate listener
does not yet receive ingress traffic.

The [website permission test](apps/admin-api/test/permission-setter.test.ts) starts
three listeners in one process. [Admin API](apps/admin-api/src/permission-setter/website-client.ts)
connects to [Agent Gateway](apps/agent-gateway/src/permissions/website-listener.ts),
which connects to [Approver](apps/approver/src/permissions/website-listener.ts).
Each connection uses mutual TLS, so both ends check the other service's
certificate. The test uses temporary certificates and local sockets.
Installed website changes still use the local access check.

```mermaid
sequenceDiagram
    participant Admin as Admin API
    participant Gateway as Agent Gateway
    participant Approver
    participant Log as Silo event log
    Admin->>Log: Read member and ownership positions
    Admin->>Gateway: Mutual TLS · member, silo, operation, change digest and request ID
    Gateway->>Approver: Mutual TLS · check this request
    Approver->>Log: Read current membership and ownership
    Approver-->>Gateway: Refusal or approval with both positions
    Gateway-->>Admin: Return the matching answer
    opt Approval matches the request and both positions
        Admin->>Log: Recheck both positions before the deadline
        opt Authority still current and command is new
            Admin->>Log: Append one website policy change
        end
    end
```

[Approver](apps/approver/src/permissions/websites.ts) also checks the current
role in OpenFGA. [Admin API](libs/computers/destinations/src/allowed-websites.ts) refuses
a late answer, a different request or a changed position. Removing and restoring
the same role changes the position, so the administrator must try again.
An exact replay on another Admin API listener returns the saved result only
after a fresh check. If either private listener is down, the replay fails and
the event log stays unchanged.

The [private launcher](infra/dev-stack/private-services.ts) supplies
[Budget](apps/budget/README.md), Approver and [Agent Gateway](apps/agent-gateway/README.md)
to the [models process](apps/server/src/models-main.ts). Budget takes the silo
lease and starts one writer. The process keeps the same locked connection
through shutdown. [Agent Gateway](apps/agent-gateway/src/main.ts) starts the reviewed
binary after the writer and private HTTP listeners are ready.
For tool calls, [startup](libs/models/gateway/runtime/src/gateway.ts) and
[catalogue updates](libs/tools/gateway/delivery/src/gateway-renderer.ts)
keep the permission and delivery addresses separate. Approver can issue
a permit. Only the [gateway receiver](apps/agent-gateway/src/tool-listener.ts)
can consume it. The receiver removes it on the first attempt, even if the body
or destination has changed. The permit still lives in the same process.
For an approved connection to an outside site, the process supplies
a [local TCP listener](apps/agent-gateway/src/README.md) to the
[relay registry](libs/isolation/network/relay/src/egress-relay.ts).
If shutdown starts before or during [receipt recovery](apps/agent-gateway/src/relay-listener.ts),
Gateway finishes checking the saved receipts and refuses all new relay permits.
The [general Approver listener](apps/approver/src/main.ts) opens a loopback port
and uses the budget actor in the same Node process. The [package chart](infra/package/chart/templates/apps.yaml)
runs the models container beside Server in one Pod. For personal key checks the chart
starts [separate Approver replicas](infra/package/chart/templates/approver.yaml).
The [five independent deployments](#application-responsibilities) are the target.

**Personal MCP keys are unavailable on a fresh packaged installation.**
The chart configures the private identity check. It does not provision the
[secret store](libs/secrets/main/src/custody/connection-custody.ts) that
[Server](apps/server/src/main.ts) needs to save a connection. The save route
returns HTTP 503 before verification. The [development stack](infra/dev-stack/connection-custody-setup.ts)
configures that store separately. Keep its keyring out of the shared models container
where Budget and the general Approver still run.

### Private requests in a packaged installation

| Caller today | What happens today |
| --- | --- |
| [Server](apps/server/src/main.ts) | Sends signed budget, provider, personal plan and child start commands to [Agent Gateway](apps/agent-gateway/src/commands/README.md). Approver rejects these routes. |
| [Ops worker](apps/ops/src/worker.ts) | Sends saved charges and Computer losses to [Budget](apps/budget/src/settlement.ts). Nightly Memory preparation uses the [private Agent Gateway listener](apps/agent-gateway/src/maintenance-listener.ts). |
| [Gateway](libs/models/gateway/runtime/src/gateway.ts) | Sends the permission request to Approver and the approved tool call to its own receiver. The [permission handler](libs/models/decisions/handler/src/decision.ts) still checks saved routine runs and calls the budget actor. |
| [Catalogue agent](libs/agents/catalogue/README.md) | Collects the server description and tool pages. Gateway owns the [installation](apps/agent-gateway/src/discovery/install-worker.ts) and [refresh](apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) workers and supplies the registered destination. The agent receives no address or credential. |
| [Personal settings on Server](apps/server/src/integrations/personal/personal-key-routes.ts) | Refuses to save or rotate a key without the secret store. With the store configured, Server requires [verification and a fresh access check](#who-sets-a-personal-mcp-key-and-who-uses-it) before saving the reference. |
| [Verification agent](libs/agents/personal/verification/src/check.ts) | When verification is available, requests one read-only identity check. Gateway asks [Approver](apps/approver/src/personal-key.ts) about the saved references. Only the [Gateway adapter](apps/agent-gateway/src/credentials/identity.ts) puts the key on the request to the reviewed MCP. |

## Business and platform libraries

Use the OpenCrane structure v2 hierarchy to find the owning domain, then the subdomain.
Every library domain has a README that maps its packages and explains how they
fit together. The domain has no source root. Create a `main` workspace only when the domain
has code of its own. Each package has its own dependencies, entry points,
guides and tests. A grouping directory such as `personal` can contain further
packages. Create packages only for real responsibilities.

```text
libs/agents/
  README.md                         Domain map and related domains
  personal/
    README.md                       Personal assistant packages
    onboarding/
      README.md
      README.robot.md
      package.json
      src/
  shared/
    README.md
    README.robot.md
    package.json
    src/
```

A package imports another package through its public name. A folder's location
does not give it permission to import its parent. Keep the graph acyclic.

```mermaid
flowchart LR
  server["Server"] -.->|survey and persona| personal["Personal · onboarding"]
  ops["Ops"] -.->|welcome completion and recovery| personal
  server -.->|creation and visibility| shared["Shared assistants"]
  personal -.-> people["People"]
  shared -.-> people
  models["Models · grant checks"] -.-> people
  computers["Computers · first start"] -.-> people
  personal -.-> log["Event Store"]
  shared -.-> log
```

The [personal assistant ID](libs/people/main/src/membership/personal-assistant-id.ts)
depends on the silo and the member. Onboarding, Models and Computers all need
the same answer. Keeping it in People lets Models check a grant without loading
the welcome workflow. Knowing an ID never grants access.

The [domain map](docs/architecture/areas.md) names all domains and subdomains.
Use the [same package structure](docs/process/standards.md#library-packages)
for business and platform libraries.

[Memory](libs/memory/README.md) shares [access checks](libs/memory/main/README.md)
between readers and writers. The Server routes supply the requester and connections.
Conversations uses [recorded facts](libs/memory/recorded-facts/README.md)
to rebuild the list of facts supplied to a turn.
Before the next call, Models checks the recorded revisions and the member's current rights.
For an agent's Memory call, [Gateway](apps/agent-gateway/src/tool-listener.ts)
binds the configured destination to its generation. Approver signs the original
request for preparation. [Gateway alone](libs/tools/dispatch/src/memory.ts)
sends it and refuses redirects. Server checks the [signed request](libs/memory/tools/README.md)
before loading history for preparation. Executing the tool still needs a
separate permission check and a single-use permit.
[Memory operation logs](libs/memory/operations/README.md) report the duration
and outcome of those checks without naming the member or copying private text.
The nightly worker in Ops follows the same revisions without opening the fact text.
Once access is confirmed, [Memory history](libs/memory/history/README.md) reads
the facts and checks each source conversation separately before returning a link.
The [Web reader](apps/web/state/memory/requests/memory-panel-reads.ts) checks the reply
with [Protocol](libs/protocol/memory/reads/README.md) and matches the scope
and fact to the current request. A member can still read a fact after losing
access to its source. Both the label and the link must then disappear.
[Change access](libs/memory/change-access/README.md) checks a proposed source
against the requester’s current rights. It also confirms permission for
a correction or deletion before the command records it.
[Write admission](libs/memory/write-admission/README.md) manages the queue
and applies the command’s input checks after authorisation.
[Agent evidence](libs/memory/agent-evidence/README.md) matches the assistant’s
signed turn to the loaded facts and checks later changes.
[Tool writes](libs/memory/tool-writes/README.md) handles assistant saves
and checks access again before releasing a receipt.
[Memory changes](libs/memory/changes/README.md) saves each fact change.
[Maintenance](libs/memory/maintenance/README.md) checks nightly settings
and the spending limit for a saved night.
[Nightly history](libs/memory/maintenance-history/README.md) shows a member
their permitted settings and earlier outcomes without scheduling work.
[Cleanup](libs/memory/cleanup/README.md) checks that old keys and search
entries are gone before Ops records completion.
[Command recovery](libs/memory/command-recovery/README.md) finds the original
request after a lost reply. Its local recovery file holds no fact text.
Web [checks each receipt](libs/protocol/memory/receipts/README.md) against
the change the member requested before confirming it.
[Initial delivery](libs/memory/initial-delivery/README.md) checks which facts
a private turn may receive and releases the text once.
[Recall](libs/memory/recall/README.md) checks supporting facts and signs the
revisions sent to an assistant.
[Turn privacy](libs/memory/turn-privacy/README.md) withdraws those facts
when they change, expire or the person loses access. Server sends Stop to
the computer running that turn. Server runs the Memory code that handles these requests.

```mermaid
flowchart LR
  web["Web Memory store"] -->|request| server["Server"]
  web -.->|validate each reply| readContract["Protocol · Memory reads"]
  server -->|scope and requester| memory["Memory access"]
  server -->|saved revisions| facts["Recorded facts"]
  facts -->|which revision applies| projections
  ops["Ops"] -->|checks supporting revisions each night| facts
  ops -->|recovers and runs cleanup jobs| cleanup["Memory cleanup"]
  cleanup -->|removes old revision keys| projections
  cleanup -->|checks that old content has gone| database
  cleanup -->|records the result| store
  models["Models"] -->|checks access history| memory
  models -->|checks revisions| facts
  conversations["Conversations"] -->|rebuilds turn history| facts
  server -->|page or fact| history["Memory history"]
  server -->|first private input| initial["Initial delivery"]
  initial -->|checks private keys| isolation["Isolation"]
  initial -->|checks initial rights| permission
  initial -->|checks saved membership| people
  initial -->|matches the active turn| conversations
  initial -->|checks the selected revisions| history
  initial -->|checks saved access| models
  initial -->|records the load| store
  server -->|later page| recall["Memory Recall"]
  recall -->|checks the turn| conversations
  recall -->|records delivery| store
  server -->|checks revisions and reports| privacy["Turn privacy"]
  privacy -->|matches the active turn| conversations
  privacy -->|checks the loaded revisions| facts
  privacy -->|checks current access| models
  privacy -->|records withdrawal| store
  recall -->|checks the page position| history
  recall -->|reads facts and links| database
  recall -->|checks the supporting facts| facts
  recall -->|checks whether this turn can use the facts| models
  server -->|write or retry| changes["Memory changes"]
  server -->|nightly settings and saved choices| maintenance["Memory maintenance"]
  maintenance -->|checks scope access| memory
  maintenance -->|checks read positions| history
  maintenance -->|reads saved choices| database
  maintenance -->|asks for one allowance| models
  maintenance -->|saves settings and results| store
  server -->|checks assistant corrections and deletions| agentEvidence["Memory agent evidence"]
  server -->|assistant saves a fact| toolWrites["Memory tool writes"]
  toolWrites -->|checks evidence for an assistant save| agentEvidence
  toolWrites -->|checks private proof| recall
  toolWrites -->|saves with the original rights| changes
  agentEvidence -->|confirms proof of returned facts| recall
  agentEvidence -->|checks earlier revisions| facts
  agentEvidence -->|looks for later changes| store
  changes -->|checks sources and permission to change a fact| changeAccess["Memory change access"]
  changeAccess -->|checks the cited message| history
  changeAccess -->|current membership| people
  changeAccess -->|checks permission failures| permission
  changeAccess -->|scope and refusal types| memory
  changeAccess -->|recognises lost access to a chat| conversations
  changes -->|reads the current fact and revision| history
  changes -->|current membership| people
  changes -->|checks fact references| facts
  changes -->|checks provider and budget for maintenance| models
  server -->|handles a full queue| writeAdmission["Memory write admission"]
  changes -->|reserves a place and reads the request| writeAdmission
  writeAdmission -->|uses the same refusal for an invalid path| memory
  changes -->|interrupted writes| recovery["Memory command recovery"]
  recovery -->|finds the original command| store
  changes -->|saves a fact change| store
  changes -->|unfinished writes| files["Private recovery directory"]
  history -->|source membership| conversations
  history -->|uses the checked scope and refusal type| memory
  history -->|scope position and saved message| store["Event Store"]
  history -->|facts and message positions| database["PostgreSQL"]
  history -->|search terms| projections["Projections"]
  memory -->|membership| people["People"]
  memory -->|current grants| permission["Permission"]
  memory -->|scope, assistant and grant events| store
  memory -->|possible owners| projections
```

Record spans `events`, `event-store`, `projections` and `handlers`. Identity uses
`auth` and Permission uses `authz`. Protocol and observability
support the domains. Keep existing event names and payloads. Each event in the
[event catalogue](docs/architecture/events.md) has one owner even when several
libraries consume it.

The [event registry](libs/events/main/src/registry.ts) brings the checks together
for storage and replay. Callers that already know the record use its owning
package. For example, [conversation membership](libs/events/conversations/membership/README.md)
reads who joined and [Computer turns](libs/events/computers/turns/README.md) checks
the saved task and provider choice. Neither check starts a Computer or grants access.

The [Computer](apps/computer/src/files/files.ts) and [Auth](libs/auth/tokens/src/command-capability.ts)
use [Digests](libs/events/digest/README.md) in Node. Files use the supplied bytes.
Signed commands keep their original JSON field order. Tool calls use the
[lossless reader](libs/events/json/README.md) to sort keys and preserve number text
before hashing. None of these calculations needs the registry or a live service.
[Tool revisions](libs/events/tools/revisions/README.md) uses the same reader to compare
the definitions saved at discovery with each review.
[File events](libs/events/files/README.md) distinguish a stored upload from its
later delivery. Server and Computer import the transfer messages directly.

### Who answers a question

This example from the [domain map](docs/architecture/dependencies.md#domain-dependencies)
shows what Routines needs. Arrows point to the owner of the answer. They do not grant
permission to import another package's private files.

```mermaid
flowchart LR
  run["Routines"] -->|agent and payer| agents["Agents"]
  run -->|membership| people["People and access"]
  run -->|prepared turn| chat["Conversations"]
  run -->|active computer turn| computer["Computers"]
  run -->|current access| permission["Permission"]
  run -->|save the outcome| record["Record"]
```

Agents supplies the shared agent's settings. Routines decides whether that agent is
eligible for this run. Permission here names the domain that owns the access rules.
In the target deployment Routines requests permission through Agent Gateway.
Approver never calls Routines or imports its scheduler. Routines remains parked.

## Application responsibilities

Deploy **five services per silo** in separate Pods. Web Server keeps the agent
connections. Admin API and Approver must each scale horizontally independently
of Web Server and each other. Budget has exactly one active writer per silo.
The arrows below show where responsibilities move. Projector and Dispatcher
remain separate Ops responsibilities outside these five services.

```mermaid
flowchart LR
  oldServer["Current apps/server"] --> server["apps/server · Web Server and agent connections"]
  oldServer --> admin["apps/admin-api · includes permission-setter"]
  oldServer --> gateway["apps/agent-gateway · permission requests and agent traffic"]
  oldServer --> approver["apps/approver · runtime permission decisions"]
  oldServer --> budget["apps/budget · one active writer"]
  oldOps["Current apps/ops"] --> projector["apps/projector · update read tables"]
  oldOps --> dispatcher["apps/dispatcher · run jobs and reactions"]
  oldOps --> ops["apps/ops · replay, upgrades and operator commands"]
```

Keep `apps/web` and `apps/computer` intact. Infrastructure owns installation,
startup order and deployment settings. Each app can decide how to handle its own workflow.
Move a decision into its library when another caller needs the same answer.

The [demo MCP server](tests/fixtures/demo-mcp/README.md) runs separately for development
and tests. The customer image excludes shared test fixtures.

- Apps use libraries through public exports. Libraries never import apps. Apps never
  import another app's source. Product code must not import from `scripts/`.
- Keep `libs/events` independent. Keep `authz` independent of `models` and `projections`
  independent of `authz`. When two domains need each other's facts, pass the checked
  facts through the caller to avoid a circular import.
- Each command makes one conditional append to one stream. Rebuild read tables from
  events. Keep business decisions in TypeScript and keep replay separate from live jobs.

### Agent Gateway and Approver

In the target design **Agent Gateway is the only client of Approver**.
Every caller asks for permission through Agent Gateway before a protected action.
A permission request identifies the caller, silo, action and resource. The service
that owns the action checks the answer and carries out only the permitted work.
For example, Dispatcher needs permission to start a computer. Dispatcher still
starts it. If the check fails or permission is unavailable, the action stops.

```mermaid
flowchart TB
  web["Web client"] -->|HTTP and WebSocket| ingress["Ingress"]
  ingress -->|web traffic| server["Web Server"]
  client["Admin client"] --> ingress
  ingress -->|admin traffic| admin["Admin API replicas"]
  admin -.->|permission request| gateway["Agent Gateway"]
  admin -->|consented provider test| verification["Verification agent"]
  verification -->|fixed model request| gateway
  server <-->|turns, files and progress| agent["Agent and bridge on a computer"]
  dispatcher["Dispatcher"] -->|authorised start or pause| agent
  server -.->|permission request| gateway
  dispatcher -.->|permission request| gateway
  routines["Routines · parked"] -.->|permission request when enabled| gateway
  gateway ---|permission check and answer| approver["Approver replicas"]
  agent -->|model and tool requests| gateway
  gateway -->|permitted model request| providers["Model providers"]
  gateway -->|permitted tool call| adapter["Adapter for the selected MCP"]
  adapter -->|approved request| mcp["MCP servers"]
```

Dotted arrows show permission requests. The plain line shows where Approver
plugs into Agent Gateway. Only agents initiate model and MCP calls. Gateway
checks permission before forwarding an agent's request. Requesting permission
never grants Web Server, a worker or Routines a way to call a model or tool.
Web Server keeps its WebSocket to the bridge on the agent's computer.

### How the catalogue agent discovers a remote MCP

[Server](apps/server/src/integrations/README.md) saves the registration.
Gateway runs the [installation and refresh workers](apps/agent-gateway/src/discovery/README.md).
The [catalogue agent](libs/agents/catalogue/README.md) can request a server
description and pages of tool names and definitions. It cannot choose a URL,
supply a key or call one of the tools it discovers.

```mermaid
sequenceDiagram
    participant Server
    participant Log as Silo event log
    participant Agent as Catalogue agent
    participant Gateway as Agent Gateway
    participant Approver
    participant MCP as Registered MCP
    Server->>Log: Save registration
    Log-->>Gateway: Registration and current policy
    Gateway->>Agent: Start installation or refresh
    loop Description and each page of tools
        Agent->>Gateway: Request description or list with optional cursor
        Gateway->>Approver: Method, job, revision and fresh request ID
        Approver->>Log: Check current registration and policy
        Approver-->>Gateway: Permission or refusal for this request
        alt Current approval matches and worker still holds the lease
            Gateway->>MCP: Resolve the registered address and request one page
            MCP-->>Gateway: Return inventory data
            Gateway-->>Agent: Supply response for validation
        else Refused, stale, cancelled or late
            Gateway-->>Agent: Stop before looking up the address
        end
    end
```

The [private launcher](infra/dev-stack/private-gateway.ts) currently supplies
the [Approver check](apps/approver/src/permissions/catalogue.ts) in the same
process. [Gateway](apps/agent-gateway/src/discovery/approval.ts) checks every
field of the reply within two seconds. If the policy changes between pages,
the next request stops. A later refresh starts from the latest saved policy.
The built-in Memory catalogue uses local definitions and makes no remote
request. Permission to read a catalogue grants no access to its tools.

### Who sets a personal MCP key and who uses it

The member sets a key on **Server**. An administrator separately decides which
tools members may use through **Admin API**. Neither action allows an agent to
send the key to an arbitrary destination.

```mermaid
flowchart TB
  subgraph settings["Configure a personal connection"]
    member["Member"] -->|save or rotate a key| server["Server"]
    server -->|stage only after the account is verified| custody[("Secret store")]
    server -->|after staging and a fresh access check| events[("Events · reference and account only")]
  end
  subgraph use["Use the connection"]
    agent["Agent on a Computer"] -->|tool request without the key| gateway["Agent Gateway"]
    verifier["Verification agent"] -->|fixed identity check| gateway
    gateway ---|Decisions plugin · permission only| approver["Approver"]
    gateway -->|one allowed request| adapter["Adapter for this MCP"]
    adapter -->|HTTPS with the key| mcp["Reviewed MCP endpoint"]
  end
  custody -->|ordinary use · release for this member and destination| adapter
  events -.->|current grants and connection revision| approver
  server -->|setup only · candidate and revision over mutual TLS| gateway
  gateway -.->|reviewed tool name only| verifier
  gateway -.->|checked account identity| server
```

Server owns the session, organisation, profile lock, key
rotation and conditional append. The verification agent can request only the
reviewed, read-only identity tool, which costs nothing to run. The adapter can
use the unsaved key once, for that check. Authenticate both services and encrypt
every hop carrying the key. Keep the key out of signed plain HTTP commands.
Before saving a key, reject an invalid identity or an account name that echoes
the key or at least eight consecutive characters from it. The
[credential check](libs/secrets/redaction/src/credential-patterns.ts) also
checks common encodings. A refusal, stale revision or failed verification must
leave the previous connection active.

When a member chooses an account and again before use,
[Account selection](libs/tools/credentials/selection/README.md) checks that
the saved revision still identifies the same account. A match alone gives
no permission to send the key.

During use, the Decisions plugin checks permission through Approver. The adapter
checks the connection and destination again, attaches the key to the outgoing
HTTPS request and checks the reply for leaked credentials. Keep the key out of
agent inputs, decisions, events and logs. This responsibility can sit beside an
MCP as a sidecar. It does not require another independently deployed service.

Today [Server](libs/tools/credentials/personal/src/personal-key-save.ts)
passes the unsaved candidate to a [private Gateway listener](apps/agent-gateway/src/credentials/listener.ts).
[Approver](apps/approver/src/personal-key.ts) receives identifiers and a revision.
The [verification agent](libs/agents/personal/verification/src/check.ts) runs as
a function inside Gateway. It can only ask for the approved tool with empty
arguments. [Gateway](apps/agent-gateway/src/credentials/identity.ts) resolves
the reviewed address and asks for a final permission check. The two seconds
allowed for that check include the time to authenticate the MCP over HTTPS.
If the check takes too long or the catalogue expires, the adapter closes the
connection without sending the key. The overall request timeout still applies.

The [package chart](infra/package/chart/templates/approver.yaml) gives personal
approval its own Deployment and private Service. Set `approver.replicas`
independently of Server and Admin API. Gateway still runs in the Server Pod.
The ingress rule admits that Pod, but the [listener](apps/approver/src/approval.ts)
requires the client certificate mounted only in the Gateway container.
[Gateway](apps/agent-gateway/src/credentials/approval.ts) keeps the key. Approver sees
the silo, member, server, connection and saved revision. Both services look up
the reviewed tool independently. They compare its digest and finish the check
on the same encrypted connection. A lost connection cancels the request.
The [exchange tests](apps/approver/test/approval-exchange.test.ts) and
[process tests](apps/approver/test/personal-main.test.ts) run locally. Ordinary
dispatch permits still share a process with the budget writer. The separate
Pods need live qualification.

Server owns member settings and records the saved connection.
[Account setup](libs/tools/account-setup/README.md) opens the configured store.
The key form receives a single operation to stage a verified key. The sign-in form
can also finish a pending consent request. A renewal worker keeps the access,
refresh and revocation readers private. These restrictions apply to the objects
passed to Server. The storage mount still belongs to the same process.

When Server
[prepares a turn](apps/server/src/chat/credentials/turn-credentials.ts),
the [account reader](libs/tools/offers/src/turn-tool-readers.ts) can ask
the [OAuth worker](libs/tools/accounts/oauth/renewal/src/oauth-refresh-worker.ts)
to renew an expired account with the identity provider. The signed selection
contains the server ID, profile ID and selection revision. It carries no key.

For an agent's MCP call, the [private launcher](infra/dev-stack/private-gateway.ts)
asks [Agent Gateway](apps/agent-gateway/src/credentials/personal-dispatch.ts)
to open the credential reader and set up renewal. For each lease, the launcher
receives a function that starts the listener. The reader stays inside Gateway’s
tool listener. Both startup paths give
[renewal](libs/tools/accounts/README.robot.md#personal-renewal) the profile lock,
the original clock, two event reads and a conditional append. The launcher keeps
the budget writer, database queries and stream administration out of
[personal dispatch startup](apps/agent-gateway/README.robot.md#personal-dispatch-startup).

The [credential broker](libs/tools/credentials/broker/src/credential-broker.ts)
checks release and passes the remaining access time to the
[MCP adapter](libs/tools/remote/src/exchange.ts). For both bearer keys and OAuth
tokens, the [HTTPS sender](libs/isolation/network/https/src/remote-https.ts) waits
for the peer certificate check before sending any HTTP headers or body. If the
access window or an earlier expiry has passed, it closes the connection. The
agent cannot reuse the permit, even when no request reached the MCP.

### How an administrator tests a provider

The target design gives the paid test to a dedicated verification agent.
An administrator chooses a configured provider and a priced model, then consents
to the charge. The agent can only ask the model to reply with OK. Its request
allows 16 output tokens and disables streaming and storage. The administrator
cannot supply a prompt, tools or a destination URL.

Agent Gateway checks the exact request against the saved attempt. Approver
checks current membership, provider permission and the selected revision.
Budget must grant a reservation within the payer's limits before a send.
Keep the dispatch record tied to that reservation so a retry can recover the
outcome without sending twice. A reachability check reads the model list and
cannot stand in for a paid model answer.

Today [provider verification](libs/models/providers/verification/src/provider-verification.ts)
still coordinates the request inside the private service. The [verification agent](libs/agents/verification/README.md)
owns the paid send through Agent Gateway. Moving the admin command off the shared
listener remains part of the [deployment plan](docs/architecture/migration-plan.md#6-five-service-deployments).

### How a policy change reaches Approver

Ingress sends an admin client's request straight to Admin API. Web Server
never proxies it. Admin API authenticates the caller and checks the admin's
right to change policy through Agent Gateway. Its `permission-setter` domain
records the accepted change in the silo event log. This domain runs inside
Admin API and has no direct connection to Approver.

```mermaid
flowchart LR
  client["Admin client"] --> ingress["Ingress"]
  ingress -->|admin commands| admin["Admin API replicas · permission-setter"]
  admin -.->|permission to change policy| gateway["Agent Gateway"]
  gateway ---|permission check and answer| approver["Approver replicas"]
  admin -->|save policy change| log["Silo event log · NATS JetStream"]
  log -->|current policy and stream positions| approver
```

Each Approver replica checks the relevant access streams before granting
permission. If a revocation is newer than the policy it has read, it must catch
up and recheck. If it cannot establish freshness, it refuses the request. The
event log remains authoritative. The split requires no additional database.

The [Gateway that issued the permit](libs/tools/mcp/sender/src/mcp-dispatch.ts) holds it
in memory. The [receiver](libs/tools/mcp/dispatch/src/mcp-dispatch-request.ts) asks
the issuer to spend it before reading the upload. When two receivers share a
live issuer, only the first can get the permit. A broken upload still consumes
it. A replacement process cannot use the old permit. The
[replica checks](docs/architecture/migration-plan.md#cross-replica-checks)
must also pass across separate Pods before the service can scale out.

For an approved call, the dispatcher selects the [local HTTP sender](libs/tools/local/README.md)
for an installed tool or the [remote HTTPS sender](libs/tools/remote/README.md)
for a reviewed remote address. Only the remote sender can attach a personal
account key. Neither sender grants permission or starts a listener.

### How spending is reserved, settled and recovered

Budget alone holds the writer lease for the silo. For a paid call, Approver
requires a reservation from Budget as part of the permission check. Holding
funds does not prove that a request was sent or paid for. Gateway must still
enforce the final permission and dispatch checks. A free call still needs
permission.

```mermaid
flowchart TB
  gateway["Agent Gateway"] ---|permission check and answer| approver["Approver"]
  approver -->|request a reservation for a paid call| budget["Budget · sole writer"]
  gateway -->|permit ID and provider counts or failure| budget
  admin["Admin API"] -->|authorised limit change| budget
  admin -->|save an admin resolution · effect.resolved| log["Silo event log"]
  budget -->|effect.observed or effect.uncertain| log
  log -->|saved observation, resolution or computer loss| dispatcher["Dispatcher"]
  dispatcher -->|send saved event references for settlement| budget
  budget -->|budget.reserved, budget.settled and other budget events| log
  log -->|replay on recovery| budget
  log -->|rebuild spending views| projector["Projector"]
  projector -->|update| tables["PostgreSQL · spending tables"]
```

- **Report a call.** Gateway supplies a permit ID and token counts, a provider
  error or a reason the result is uncertain. Budget checks the permit and the
  price table saved with the reservation. Gateway cannot supply an amount.
  An unmatched permit raises a security alert and creates no charge.
- **Settle a call.** In the target, Dispatcher gives Budget the saved event
  references. Budget checks the evidence and updates the charge or its certainty
  only when it changes. Repeating a job must never charge twice. A settlement
  cannot authorise another call.
- **Change a limit.** Only Budget records `budget.ceiling_set` after an
  authorised change. The permission to request a change and the spending
  limit itself are separate facts.
- **Recover.** The active writer replays `budget-<silo>` to restore holds,
  limits and charges in integer euro cents. The existing event source is
  `models`. The silo identifies which installation owns the stream. Projector
  can rebuild the spending tables independently. Replay runs no live jobs.

Installed silos still run the [Gateway reader](libs/models/gateway/runtime/src/gateway.ts)
and writer in the same [process](apps/server/src/models-main.ts). Gateway
keeps its usage file and cursor. [Budget](apps/budget/src/usage/poll.ts)
waits for the reader, checks its writer lease before opening a new spending
period and checks it again before expiring reservations. A lost lease stops
the writer even if the underlying error looks like a temporary broker outage.

[Isolated tests](apps/budget/test/usage/README.md) send these reports over
a separate connection with mutual TLS. The reader advances past each report
only after the writer confirms its permit ID. A lost reply leaves that line
for replay. The [Budget poll](apps/budget/src/usage/poll.ts) checks the
same lease and waits for the reader. Independent deployments must preserve
that order and give the writer permission to save evidence and alerts without
granting it permission to approve calls.

The [dispatcher](libs/budgets/writer/src/settlement-handler.ts) sends the event ID
and permit or Computer stream to the [Budget listener](apps/budget/src/settlement.ts).
Budget checks the saved evidence with the [receipt rules](libs/budgets/settlement/README.md).
Approver rejects both settlement routes.
Budget still shares a process and writer with Approver until the
[deployment split](docs/architecture/migration-plan.md#6-five-service-deployments). See the [event catalogue](docs/architecture/events.md)
for the evidence each command needs.

## Package boundaries under review

An agent needs permission to use a tool. Approver checks whether the call is allowed.
Agent Gateway owns the receiver that can spend the permit. Keeping their imports
separate lets us change how a tool is contacted without giving Approver a way to send
the request.

The arrows below show source imports. Dotted arrows carry types only.

```mermaid
flowchart LR
  approver["apps/approver"] --> handler["models/decisions/handler"]
  handler -.-> contracts["models/decisions/contracts"]
  contracts -.-> permit["tools/mcp/dispatch<br/>permit operations"]
  gateway["apps/agent-gateway"] -.-> contracts
  gateway --> sender["tools/mcp/sender<br/>sends permitted calls"]
  sender --> records["tools/mcp/dispatch<br/>request checks and records"]
  sender -.-> permit
  sender --> broker["tools/credentials/broker<br/>one delivery"]
  broker --> release["tools/credentials/release<br/>evidence and receipt"]
  release --> routine["tools/credentials/routine-release<br/>company account and tool"]
  routine --> approval["routines/company-approval<br/>saved run and owner's decision"]
```

The [contract test](tests/integration/models/mcp/test/permit-contract.test.ts) checks
that the permit methods used by Approver still match Gateway. The
[workspace graph](docs/architecture/workspaces.md) lists direct dependencies for
every package. The [service checks](scripts/ci/service-access.mjs) restrict who can
create a sender.

The broker exports a prepared call and never the credential. The
[dependency rules](.dependency-cruiser.cjs) list who may import each step, and they refuse any
path from Approver, Web Server, Admin API or Budget Writer source to the sender, the broker
or the functions that send local and remote MCP requests.

Saved routines remain readable while scheduling is switched off. The event registry needs the
record definitions, and rebuilding a routine needs the registry's parser, so they stay apart.

```mermaid
flowchart LR
  tables["projections/routines<br/>tables and rebuild"] --> state["events/routines/state<br/>rebuilt routine"]
  tables --> runner["projections/main<br/>database and runner"]
  state --> registry["events/main<br/>registry and parser"]
  registry --> records["events/routines/records<br/>names and checks"]
  schedule["events/routines/schedule<br/>calendar dates"] --> records
```

A library has no file limit. A new package needs its own purpose and callers, while a large file
can be split inside its package. Data shapes go in `src/models`, away from the rules that change
them and the code that saves them.

## Backend migration

The [file map](docs/architecture/backend-moves.csv) covers all 491 TypeScript files,
one Python helper and one licence notice under the three source directories at the
starting revision. The table below counts those 493 original files.
The event writer check uses two additional **Split** rows while each file
still serves more than one purpose.

- [Computer lifecycle](libs/computers/lifecycle/src/lifecycle.ts) still handles
  personal assistant creation and computer management. Its ten reads moved
  from `apps/ops/src/lifecycle.ts`.
- [Delegated turns](libs/models/decisions/native-delegation/src/descendant-admission.ts) still
  record `delegation.started` for Conversations. The two reads moved from
  `libs/models/src/descendant-admission.ts`. Move the writer to Conversations
  when it can be separated from the checks in Models.

Count each read once at its current path in the [read inventory](scripts/whole-stream-reads.json).

Filter the map by file to find a caller or by responsibility to see the proposed work.
The original `apps/decisions` destinations predate the five service deployments.
Use the [target application files](#proposed-application-files) for those rows and
check the dependencies and behaviour before each move.

| Source at the starting revision | Keep | Group | Move | Split | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| `apps/server/src` | 64 | 0 | 131 | 73 | 268 |
| `apps/ops/src` | 5 | 0 | 19 | 7 | 31 |
| `libs/models/src` | 1 | 45 | 115 | 33 | 194 |

**Keep** retains the current home. **Group** moves within a package. **Move**
changes the package. **Split** separates operations. Review each access check
individually and preserve its behaviour. The [read inventory](scripts/whole-stream-reads.json)
at the start covers 279 reads in these trees plus an operator replay read.
A count may follow a move once. Only import paths, import splits with unchanged
bindings and new JSDoc can change with it. Never raise the total or transfer
an allowance to a new operation. Reduce counts as bounded reads replace old ones.

### Proposed application files

```text
apps/
  server/src/
    main.ts                 Start Web Server and connect users to agents
    server.ts               Register Fastify routes
    websocket.ts            Manage browser connections
    chat/                   HTTP, live replies and computer connections
    onboarding/             Welcome, persona and account endpoints
    files/                  Upload requests and file transfer
    integrations/           Member connections and account callbacks
    members/                Member and group endpoints
    models/                 Model access and spending endpoints
    computers/              Desktop and screenshot endpoints
    memory/                 Memory endpoints and computer messages
    routines/reads/         Existing routine read endpoints
  admin-api/src/
    main.ts                 Start the service for authenticated admin commands
    permission-setter/      Check and record policy changes
    providers/              Provider administration
    effects/                Record an admin resolution for an uncertain charge
  approver/src/
    main.ts                 Accept permission checks only from Agent Gateway
    http/                   Decode requests and return permission decisions
  agent-gateway/src/
    main.ts                 Enforce permissions and route agent traffic
  budget/src/
    main.ts                 Acquire the writer lease and recover spending
    routines/               Check leadership and recover existing stops
  projector/src/
    main.ts                 Select the live read tables and initialise them
    projection-reader.ts    Run and stop the live reader
  dispatcher/src/
    main.ts                 Start handlers, recover pending work and drain on exit
    dispatcher-database.ts  Open the worker and queue connections
    routines/               Wire the existing scheduler when enabled
  ops/src/
    ops.ts                  Select an operator command
    jobs.ts                 Parse arguments and report failed jobs
    replay.ts               Rebuild and verify read tables
    upgrade-handlers.ts     Upgrade handler registrations
    migrate-*.ts            Run a specific migration
```

These are the main entry points and folders. Existing route names can stay in place
while their business operations move. The Server process no longer imports Ops.
The original seven imports and the old path from turn starts to upload routes
appear in the [backend dependency graphs](docs/architecture/dependencies.md#backend-imports).

[Server tests](apps/server/test/README.md) use [Computers](libs/computers/lifecycle/README.md)
for lifecycle operations and [Isolation](libs/isolation/workloads/kubernetes/README.md) for the
Kubernetes client. Some tests still use the [Ops routine helpers](apps/ops/test/support/README.md)
to hold the clock, claim due work and exercise scheduler handover.

### Server

Keep the network request, response, cancellation and connection lifetime in Server.
A route may call several owners to build one reply. Take Fastify types out of a
business operation before moving it. Pass the checked inputs it actually uses.

| Starting point in `apps/server/src` | What moves and where |
| --- | --- |
| `members/` and `assistants/commands.ts` | People owns invitations, roles, ownership and departure. `agents/shared` owns shared agent creation. Keep group membership checks distinct. |
| `onboarding/` | `agents/personal/onboarding` owns survey history, persona revisions, approvals, script choice and saved answers. [Assistant messages](libs/protocol/agents/README.md) define browser requests and replies. |
| `chat/commands.ts`, `turns.ts`, `reports.ts` and `child-*.ts` | Conversations owns messages, turns, child requests and report facts. Computers owns the computer lifecycle. Keep socket work in Server. |
| `chat/approvals.ts`, `turn-tools.ts` and `integrations/` | Tools owns catalogue discovery, account selection, tool policy and approval outcomes. The public install route and the private catalogue refresh use the same discovery operation. |
| `computers/` and `files/` | Computers owns desktop viewing and control. Files owns submission, inspection, storage and delivery decisions. Keep HTTP and WebSocket transfer in Server. |
| `memory/` and `chat/recall-*.ts` | Memory owns recall preparation, fact changes, history and maintenance. Keep the request and computer message handlers in Server. |
| `models/`, `providers/` and `effects/` | Models owns provider choice and spending pages. Budgets checks receipts and records charges. Ingress sends admin commands directly to Admin API. Web Server handles member requests. |
| `routine-*.ts` | Routines owns schedules, agent eligibility and run outcomes. Keep the read routes and socket sender in Server. Keep active budget ownership in Budget. |
| `models-main.ts`, `models-route.ts` and `models-memory.ts` | Separate gateway routing, permission checks, admin policy changes and the budget writer. Keep destination settings with the process that opens the connection. |

[Computers](libs/computers/lifecycle/src/child-start.ts) starts the child turn
and writes the computer event. Conversations decides whether the turn can start.
The private model process can start a child turn without loading file publication
or public routes. [Conversations](libs/conversations/turns/src/agent-session.ts)
checks the saved session before a turn, a credential request or a report.
Server handles file publication when a report arrives. Only the three callers
below supply bytes to [Files](libs/files/submission/src/upload.ts).
[Server](apps/server/src/files/inspection/README.md) starts and stops the worker.
Only that worker loads the [file parsers](libs/files/inspection/README.md).
Submission reads the inspection result separately. It shares
[file errors](libs/files/main/README.md) with Delivery and Storage. Neither
package needs to load the upload commands to recognise an outage.
Server supplies the [scanner client](libs/files/scanning/README.md).
The installation checks use the same client without loading chat history.

```mermaid
flowchart LR
  upload["Browser upload route"] --> submit["Files · submission"]
  capture["Screenshot route"] --> submit
  artifact["Computer artefact receiver"] --> submit
  submit -->|asks for format| worker["Server · worker thread"]
  worker --> inspect["Files · inspection"]
  submit -->|requests a scan| scan["Files · scanning"]
  scan -->|HTTPS| clam["ClamAV"]
  submit --> storage["Files · storage"]
  submit --> record["Record · append outcome"]
```

### Ops

Split `worker.ts` by what the process does. Projector follows the log and updates
read tables. Dispatcher acts on events and recovers unfinished jobs. Ops runs explicit
commands. Never run live handlers while replaying history.

| Starting point in `apps/ops/src` | What moves and where |
| --- | --- |
| `worker.ts` and `projection-reader.ts` | Projector selects a mode, initialises all its tables and runs the reader. `libs/projections` retains table writes and rebuild logic. Use the same table list for initialisation and polling. |
| `worker.ts` and `dispatcher-database.ts` | Dispatcher opens the two pools, wires handlers, recovers work before accepting jobs and manages shutdown. |
| `dispatcher-handlers.ts`, `event-input.ts` and `jobs.ts` | `libs/handlers` supplies the enabled handler names for live work and upgrades, failure classification and job queries. Ops owns command input and output. |
| `lifecycle.ts` and `computer-activity.ts` | Agents creates the personal agent. Computers claims, pauses, resumes and watches the computer. Replace the shared full history reader with bounded facts. |
| `kubernetes.ts`, `kubernetes-field.ts` and `mcp-kubernetes.ts` | `isolation/workloads/kubernetes` owns the Kubernetes operations. Move the hosted workload template with its consumers, including the installation checks. |
| `departure-cleanup.ts` and `welcome-recovery.ts` | People coordinates departure. Agents identifies unfinished welcomes. Handlers restores missing work. |
| Nightly work and [Memory cleanup](libs/memory/cleanup/README.md) | Memory checks the chosen facts and recovers cleanup jobs. Ops supplies the scheduler, queue and separate content connection. |
| `hosted-image-*.ts` and `mcp-stop.ts` | Tools owns image checks and tool instance transitions. Dispatcher supplies the scanner and workload operations. |
| `routine-*.ts` | Routines decides due, missed and skipped occurrences. Dispatcher owns the scheduling process and lease. Keep the routine read table independent of scheduling. |

Here is the proposed dependency graph for joining and resuming work. Both entry
points use the same Computers operations. The app that starts a computer supplies
the workload client. No application needs to import another application's source.

```mermaid
flowchart LR
  dispatcher["Dispatcher"] -->|create personal agent| agents["Agents"]
  dispatcher -->|claim and suspend| computers["Computers"]
  server["Server"] -->|resume for chat| computers
  computers -->|workload operations| isolation["Isolation"]
  dispatcher -->|recover jobs| handlers["Handlers"]
  ops["Ops"] -->|inspect and upgrade| handlers
```

### Models

[Models](libs/models/README.md) handles selection, call admission and the
review of disputed charges. [Budgets](libs/budgets/README.md) owns replay
of limits, holds and charges. [Settlement](libs/budgets/settlement/README.md)
checks receipts against the saved price before the writer records a charge.
The [page reader](libs/budgets/pages/README.md) shows each member's charges.
[Spending reports](libs/models/spending/pages/README.md) select public rows
for administrators. They check the [saved position](libs/models/spending/cursors/README.md)
against the report and the latest spending tables.
[Budget accounting](libs/budgets/accounting/README.md) builds these tables
from the event log. It supplies the same rows to replay and live readers.
The [stop reader](libs/budgets/stops/README.md) supplies the allowance
checks used by Conversations and Models. Server uses the same reader to
explain a stop and to select which messages to send to the computer.

Decide where a file belongs by the answer it provides. For example,
a personal ChatGPT plan affects model admission. A personal tool account belongs
to Tools and accounts.

```text
libs/budgets/accounting/src/
  accounting.ts
  accounting.types.ts
  accounting-progress.ts
  current-effects.ts
  rebuild.ts
libs/budgets/ceilings/src/
  budget-change.ts
  budget-migration.ts
  ceiling-command.ts
  ceiling-receipt-recovery.ts
libs/budgets/choices/src/
  budget-choices.ts
  budget-resource.ts
  budget-resource.types.ts
  budget-scope.ts
  refusal.ts
libs/budgets/commands/src/
  command-reply.ts
  command-transport.ts
  command-transport.types.ts
libs/budgets/pages/src/
  budget-page.types.ts
  budget-read.ts
  member-budget.ts
libs/budgets/replay/src/
  snapshot.ts
  state.ts
  state.types.ts
  totals.ts
libs/budgets/reservations/src/
  dispatch.ts
  dispatch.types.ts
  reservation.ts
libs/budgets/settlement/src/
  settlement-amount.ts
libs/budgets/stops/src/
  budget-stop.types.ts
  budget-turn.ts
  pending-budget-stops.ts
libs/budgets/writer/src/
  budget-writer.ts
  budget-writer.types.ts
  settlement-handler.ts
  settlement.ts
  settlement.types.ts
libs/models/pricing/src/
  pricing.ts
libs/models/spending/
  cursors/src/
  pages/src/
    current-effects-page.ts
    spending-calls-page.ts
    spending-effects-page.ts
    spending-page.ts
libs/tools/mcp/sender/src/
  mcp-dispatch.ts
libs/tools/credentials/broker/src/
  personal-mcp-dispatch.ts
  credential-broker.ts
  credential-broker.types.ts
libs/tools/credentials/release/src/
  credential-release.ts
  credential-release.types.ts
  account.ts
  decision.ts
  refusal.ts
libs/tools/credentials/routine-release/src/
  routine-company-release.ts
```

| Starting point in `libs/models/src` | Proposed owner |
| --- | --- |
| `routing.ts`, `providers.ts`, `provider-bindings.ts` | Model selection. Preserve the small `@opencrane/models-routing` export used by the computer image. |
| `decision-provider.ts`, `provider-turns.ts`, `chatgpt/` | Call admission. Approver handles runtime permission checks. Models keeps personal plan choices. |
| `actor.ts`, `state.ts`, `budget-*.ts`, `accounting.ts`, `settlement-*.ts`, `reconciliation.ts` | Models supplies pricing. Budgets replays limits, reservations and final charges in integer euro cents. Accounting updates the spending tables. Projections supplies the indexes and compares batches. |
| `ownership*.ts` | People owns ownership and changes to grants. |
| `decision-grants.ts` | Authz reads the saved grants and keeps the position used to check a model decision. |
| `personal-assistant-id.ts` | People derives the ID from membership. |
| `welcome-completion.ts` | [Personal onboarding](libs/agents/personal/onboarding/completion/src/welcome-completion.ts) checks the saved answer against the same welcome script used by Server. |
| `conversation.ts`, `decision-conversation*.ts`, `decision-summary.ts` | Conversations supplies participation. Models keeps the summaries needed for decisions. |
| `approv*.ts`, `tool-*.ts`, `mcp*.ts`, `hosted-*.ts`, account and OAuth files | Tools owns catalogue, account selection and approval. Separate memory requests from general tool dispatch. Keep credential material with Secrets. |
| `loaded-memory.ts`, `memory-*.ts` | Memory owns recall, history and preparation. Conversations keeps ownership of turn events, including `agent.memory_context_recorded`. |
| `routine-*.ts`, `provider-routine-presence.ts`, `root-stop-evidence.ts` | Projections supplies provider usage. Routines checks a run before requesting permission. Tools supplies the selected account. Models decides provider retirement. Budget records a spending stop. |
| `decision.ts` and `decision-context.ts` | Approver answers permission checks from Agent Gateway. Move dispatch to the gateway, policy changes to Admin API and settlement to Budget. |
| `event-history.ts`, `budget-migration.ts` and `append-checked-state.ts` | Record supplies bounded reads, event construction and append outcomes. Preserve source and command identity. Keep conversation closure in Conversations and the [default payer migration](libs/budgets/ceilings/src/budget-migration.ts) in Budgets. |

[BudgetActor](libs/budgets/actor/src/actor.ts) serialises spending changes
for the silo. [Write recovery](libs/budgets/writer/README.md) checks whether an
interrupted append succeeded before the actor can reserve or release more money.
[Spending limits](libs/budgets/ceilings/README.md) checks a retry
against the original receipt. The [spending choice reader](libs/budgets/choices/README.md)
checks the payer or assistant before a limit is saved. The [budget page reader](libs/budgets/pages/README.md)
reads the projected state and can apply newer events. [Model pricing](libs/models/pricing/src/pricing.ts) supplies
the tariff for a reservation. A retired model disappears from new choices, but
its saved tariff must still price a late receipt. Replay uses those same rules.

Approval and account operations import `envelope` and `history`
directly from [Event Store](libs/event-store/README.md). They can record their
own changes without loading the budget writer to obtain those helpers.

### Following a welcome answer

When welcome is enabled, [the store](apps/web/state/onboarding/chat/welcome-chat.store.ts)
sends the answer to [Server](apps/server/src/onboarding/routes.ts). The store checks the
reply against [Protocol](libs/protocol/agents/welcome/src/welcome.ts).
A saved answer can remain pending until the worker records completion.
Checking the receipt never sends the answer a second time.

```mermaid
flowchart TB
  web["Web · WelcomeChatStore"] -->|send answer or check receipt| server
  web -->|validate reply| protocol["Protocol · welcome"]
  protocol -.->|check step numbers| summary["Protocol · progress"]
  summary -.-> entry["Protocol · setup pages and welcome states"]
  summary -.-> fields["Protocol · saved survey answers"]
  protocol -.-> entry
  server -.->|name the saved state| summary
  server["Server · onboarding routes"] -->|check and save answer| agents["Agents · welcome"]
  dispatcher["Ops · dispatcher"] -->|confirm or recover| completion["Agents · completion"]
  completion -->|record completion| log
  agents -.->|read saved steps| progress["Agents · history"]
  survey["Agents · survey"] -.->|check generation| progress
  survey -.->|render a draft| persona["Agents · persona"]
  server -->|save survey or approval| survey
  survey -->|save change| append["Agents · onboarding write"]
  agents -->|save answer| append
  append -->|confirm the saved command| progress
  progress -->|read saved progress| log
  agents -.-> records["Events · onboarding"]
  records -.-> personalText["Events · Memory text"]
  append -->|append one event per command| log["Record · event store"]
  projector["Ops · projector"] -->|read saved events| log
  projector -->|update read tables| tables["Record · projections"]
  completion -->|restore missing jobs| jobs["Record · handlers"]
```

```text
libs/agents/personal/onboarding/
  main/src/                   Personal history, conditional writes and receipts
  survey/src/                 Answers, revision commands and approvals
  persona/src/                Drafts and approved assistant instructions
  welcome/src/                Next page, questions, answers and personal chat access
  completion/src/             Ops handler and recovery for pending answers
libs/events/agents/onboarding/src/
  survey.ts                   Saved personal events and the writer for each
  ciphertext.ts               Encrypted answer format
libs/events/memory/text/src/
  memory-text.ts              Shared byte and character limits
libs/protocol/agents/survey/src/
  survey.ts                   Saved answers for the four survey steps
  survey-commands.ts          Save, skip, restart, revise or approve
libs/protocol/agents/onboarding/src/
  entry.ts                    Next page after sign-in
  routes.ts                   Shared paths for setup requests
libs/protocol/agents/progress/src/
  progress.ts                 Saved answers and a summary without private text
libs/protocol/agents/persona/src/
  persona.ts                  Revision and approval contracts
libs/protocol/agents/welcome/src/
  welcome.ts                  Saved replies and archive choices
  welcome-commands.ts         Start and answer contracts
```

Keep `script.ts` as the one source for the step expected for each agent assignment.
Both the command and the worker check the saved script version. Recovery distinguishes
an absent job from a failed job. The worker must recognise an already completed answer
after restarting.

## Web application

### Onboarding screens

The [three welcome screens](apps/web/src/app/features/agents/welcome/README.md)
delegate requests and drafts to [Web state](apps/web/state/onboarding/README.md).
Each screen creates a store for that visit. Survey restores individual answers,
persona review checks the current revision and welcome chat checks the
approval needed to start. Each passes the corresponding
[Protocol check](libs/protocol/agents/README.md) to the same reader.
These boundaries leave the existing entry decisions and feature availability intact.

#### Starting dependencies

Each arrow shows a request made by a component at the starting revision.

```mermaid
flowchart LR
  survey["survey.ts"] --> progress["GET /api/onboarding"]
  persona["persona-review.ts"] --> progress
  welcome["welcome-chat.ts"] --> progress
```

#### Current dependencies

An arrow shows which code the caller uses. The screen stores share the progress reader.
Each screen store manages its own workflow.

```mermaid
flowchart LR
  survey["SurveyComponent"] --> surveyStore["SurveyStore"]
  persona["PersonaReviewComponent"] --> personaStore["PersonaReviewStore"]
  welcome["WelcomeChatComponent"] --> welcomeStore["WelcomeChatStore"]
  surveyStore --> progress["OnboardingProgressStore"]
  personaStore --> progress
  welcomeStore --> progress
  progress --> contract["Protocol · Agents"]
```

`OnboardingProgressStore` owns the progress request and exposes checked progress through
read-only signals. A screen store can request a refresh. It must not keep a second writable
copy of progress.

`PersonaReviewComponent` forwards edited text to
`PersonaReviewStore.edit(text)` and reads `draft()` and `canSave()`. On Save, the store
sends the request and checks the reply using Protocol. If another device saved a newer
revision, the store keeps the unsaved draft beside it. If the reply was lost, the store
checks the original command ID. The component only renders the resulting choices.

### Web files

Keep one Angular application. Group features by domain and state by the work it manages.
This example shows where to put a file. Create a folder only when it has a real caller.

```text
apps/web/
├── src/app/
│   ├── app.component.ts
│   ├── core/                         Browser connections and navigation
│   ├── layouts/                      Workspace, organisation and settings frames
│   ├── elements/                     Controls used across domains
│   │   ├── dialogs/
│   │   └── status/
│   └── features/
│       ├── people/
│       │   ├── directory/            Member search and group creation
│       │   ├── elements/             Lists, group controls and invitation drawer
│       │   ├── groups/               Membership reviews
│       │   ├── invitations/          Accept an invitation after sign-in
│       │   ├── ownership/            Appointments and step-downs
│       │   ├── shared-assistants/    Group assistant setup
│       │   └── members/
│       │       ├── member-detail-screen.component.ts
│       │       ├── member-detail-screen.component.html
│       │       ├── member-detail-screen.component.css
│       │       └── test/             Details, roles and departures
│       ├── agents/welcome/
│       │   ├── survey/               Survey form and screen tests
│       │   ├── persona/              Review and confirmation dialogs
│       │   └── chat/                 Saved welcome or assistant setup
│       ├── conversations/            Workspace, direct chat and history
│       ├── computers/                Live view and screenshots
│       ├── tools/                    Integrations, accounts and approvals
│       ├── models/                   Providers, usage and spending
│       ├── memory/
│       ├── files/
│       ├── routines/
│       ├── identity/
│       └── record/
└── state/                            Angular state library private to Web
    ├── people/
    │   ├── people.store.ts           Directory visit and new group
    │   ├── members/
    │   │   ├── member-detail.store.ts
    │   │   └── search/members.store.ts
    │   ├── groups/                   Membership and search panel
    │   ├── invitations/              Issue and accept links
    │   ├── ownership/                Owner list and pending commands
    │   └── shared-assistants/         Group choices and creation
    └── onboarding/
        ├── entry.ts                  Next page after sign-in
        ├── requests/                 Shared sender and reply reader
        ├── progress/                 Checked answers for one visit
        ├── survey/
        │   ├── survey.store.ts
        │   └── drafts/               Name, style and task choices
        ├── persona/                  Current revision and changes
        └── chat/                     Answer and archive choice
```

### How a screen gets its data

Solid arrows show code dependencies. Dotted arrows show target network
requests through ingress. The requesting store uses the contract of the API
that serves that route.

```mermaid
flowchart TB
  screen["Feature component"] --> elements["Reusable elements"]
  screen -->|signals and actions| store["apps/web/state"]
  store -->|validators| protocol["libs/protocol"]
  store -.->|member requests| server["apps/server"]
  store -.->|admin requests| admin["apps/admin-api"]
  admin --> protocol
  server --> protocol
  server --> agents["libs/agents"]
  agents --> record["Event store"]
```

| Owner | Responsibilities |
| --- | --- |
| Component | Render read-only signals, forward actions and manage DOM work such as focus. Keep writable state, requests, timers and response parsing out of components. |
| Element | Receive values with `input()` and emit user actions with `output()`. A dialog receives its open state and emits a close request. |
| Store | Own private writable signals. Expose read-only signals, `computed()` values and named actions. Make API calls, cancel stale requests, call shared validators and turn replies into screen state. |
| Protocol | Define requests, replies, receipts and validators by domain. Check which command or revision a reply describes. Remain independent of Angular and HTTP clients. |
| Browser configuration | Use the page origin. Defer a settings package until needed. Keep deployment credentials and server settings out of the browser. |
| Business library | Decide what the person may do next using the saved facts. Each API enforces this on the requests it serves. |

[Conversation list sections](libs/protocol/conversations/list/README.md)
let Web choose the same view from a saved link or a request for the next page.
Web reads [transcript event names](libs/protocol/conversations/transcript/README.md)
from Protocol. A store checks the original command and the matching saved change
before confirming a reply. The display code uses these names to distinguish a
message from a file, a tool result or an interrupted turn.

Use standalone Angular components, `OnPush`, `inject()`, signals and built-in template control
flow. Keep the `Component` class suffix and `.component.*` filenames. Use `MembersStore` in
`members.store.ts`. The store is the state handler. Avoid adding another service that only
forwards its calls.

Provide a store at the narrowest level that owns its lifetime. Scope an onboarding store
to the active flow. On navigation, cancel outstanding reads and discard private drafts
when their owner closes. A later reply must never overwrite a newer edit. Keep browser
session state at application level. Stores cannot import components.

The workspace brings together panels from other features. For example, Files supplies
the attachment preview and Computers supplies Live View. Neither panel reaches into the
conversation store. The workspace passes the selected conversation and handles panel events.

## Migration order and proof

Use npm workspaces and dependency-cruiser. The arrows show prerequisites.
The [detailed sequence](docs/architecture/migration-plan.md) lists the imports,
checks and deployment work for each step. Keep the [library order](docs/architecture/dependencies.md#allowed-library-imports)
even when a business question runs in the opposite direction.

```mermaid
flowchart TB
  checks["1 · Automatic checks"] --> record["2 · Record and Permission"]
  record --> isolation["3 · Isolation and Server imports from Ops"]
  isolation --> people["4 · People and access"]
  people --> shared["Shared Memory readers"]
  shared --> models["Model admission"]
  models --> chat["5 · Conversations and Files"]
  chat --> pods["6 · Five service deployments"]
  pods --> tools["7 · Agents, Computers, Tools and Secrets"]
  tools --> memory["8 · Memory History, Recall and Changes"]
  shared --> memory
  memory -.->|when reopened| routines["Routines"]
```

Preserve feature behaviour and verify each move before landing. Keep Web changes
with their features. Include infrastructure and deployment scripts in the checks.
Review the shared [event ownership rules](docs/architecture/areas.md#event-ownership)
when a command changes hands.
