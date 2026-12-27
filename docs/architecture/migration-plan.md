# Domain migration plan

[Priority and deployment decisions](../../plan.md#domain-cleanup) ·
[Target architecture](../../ARCHITECTURE.md) · [Review evidence](review-context.md) ·
[Source inventory](backend-moves.csv) · [Import order](dependencies.md#allowed-library-imports)

This is clean-up work on the clean-code map (#1031). Keep the product working at
each commit. A recovered archive reply or persona approval is a regression test.
Neither is a new feature. The steps describe dependencies, not a stack of eight PRs.

## Package layout across the repository

Use the [library standard](../process/standards.md#library-packages) across
`libs/`. Keep a README at the domain root, an optional main package and peer subdomain
packages. Group further by responsibility, as in
`libs/agents/personal/onboarding/welcome/src`. Never have both `libs/agents/src` and
`libs/agents/shared/src`.

1. Teach npm, TypeScript, test discovery, dependency checks, read and event
   checks, documentation checks and image builds to recognise nested workspaces.
2. Start with Agents. Import personal onboarding and shared assistant operations
   from their owning modules. Remove forwarding packages. Verify both callers.
3. Move remaining packages in dependency order, from Events and the platform
   libraries through People and Models to their consumers. Move relative paths,
   entry points and build inputs together. Keep links to historical revisions fixed.
4. Split distinct subdomains into peer packages as their dependencies close.
   Keep the public import path stable where possible. Update the live package
   graph and verify each move in an isolated checkout.

## Repository quality checks

Use the [quality checks and review guide](quality-checks.md) to find the
commands for each rule and the evidence that still needs a reviewer.

1. Inventory every workspace, application folder and export. Count implementation,
   declarations, templates, styles and tests. Count a library recursively across
   its package and an app one folder at a time. Keep required guides, package
   metadata and build configuration separate. Show each app folder above
   five and stop new violations. Split library files by responsibility, without a limit
   on how many a package holds. Split app folders. Existing findings remain open until resolved.
2. Import from the file an operation belongs to through an explicit package export.
   Remove barrels, including type forwarding. Only apps launch live services.
   Keep test servers under shared fixtures. Verify the dependency graph in Git.
   Split Events by the [event owners](areas.md), starting with independent
   contracts. The registry still checks all event types together.
3. Check types and domain values in implementation and tests, including inferred
   types, promises, defaults and templates. Check Angular naming, stores and
   requests. Check JSDoc, the package guides, diagrams and runnable examples.
   Review the meaning of each value and the accuracy of the guides with the code.
4. Run these checks with the existing lint, compiler, event, licence, build and
   test gates. Report failures and checks which did not run. Keep the full audit
   distinct from the comparison with a previous revision. No earlier finding
   counts as approval. Human review and fresh installation tests remain separate.
5. Report the numbers for each rule and the unreviewed areas. Verify ownership,
   direct imports, failure paths and replay before marking a domain complete.
   Do not infer a percentage of the whole migration from the path inventory.

## How to move a file

1. Trace imports, type exports, scripts and runtime callers from the pinned revision
   and repeat on the current branch. Resolve each part of a Split row before moving
   it. Prove the new package graph is acyclic. Never add a temporary import from a
   library into an app. Change consumers with the export and remove the old copy.
2. Pin success, refusal, retries, command identity and replay where relevant. Move
   access checks without changing behaviour. Review each such move separately,
   including the two-second limit, streams checked and order of reads. Keep money
   in integer euro cents and one conditional append to one stream per command.
3. Keep tests, package exports, declarations, images and both READMEs with the move.
   Update the graphs and the decreasing exception lists. Compare reads against the
   base before and after. During a move, change only import paths, split imports
   without changing any bindings and add JSDoc. Keep the implementation intact.
   Review each transferred read separately. Its original path must disappear,
   its expressions must match and the count must stay the same. If a later
   change would obscure that comparison, make it after the verified move
   is in the base revision. Keep the read check in force throughout.
   When a mixed file blocks a move, relocate complete declarations verbatim in
   a separate structural commit. Prefer extracting the fields a consumer needs
   when a type combines several responsibilities. Make that a separate type-only
   commit. Check both callers and compare the emitted JavaScript before moving
   any runtime code. For example, conversation access needs the silo, store,
   database and access binding. Provider verification and routine wake-up belong
   with their Server callers. Generalise methods only after the files are in place.
   Review the move and the refactoring separately.
4. Run focused tests, lint, typecheck, tests and the catalogue check. Verify the
   affected journey on a fresh stack before landing. Keep live results separate
   from source checks. Revert the smallest complete change if behaviour differs.

## TypeScript style after each structural move

Use the [original OpenCrane guidance](https://github.com/elewa-git/opencrane/blob/develop/AGENTS.md)
for [TypeScript](https://github.com/elewa-git/opencrane/blob/develop/docs/agents/typescript.md),
[Angular](https://github.com/elewa-git/opencrane/blob/develop/docs/agents/angular.md)
and [module responsibilities](https://github.com/elewa-git/opencrane/blob/develop/docs/agents/maintainability.md).
Keep the [local build settings](../../tsconfig.base.json) and the agreed store boundaries.

1. Reject `any` and `unknown` types. Check inferred types with the compiler in each
   project. Inspect callbacks, destructuring, collection elements, promises and
   return values even when strict compilation passes. Check external data at entry
   with the validator for that operation, including successful HTTP replies.
   When several operations share a reader, pass the validator and infer the
   result from it. A validator can change the input, so return the checked value.
   See the [onboarding reader](../../apps/web/state/onboarding/requests/onboarding-reply.ts).
   Once the input is checked, keep its value type through collections as in
   [the tool comparison](../../apps/web/state/tools/comparison/tool-changes.ts).
   Inspect uninitialised variables at their use sites and fix missing imports
   before counting findings. Review literal comparisons, switch cases, unions
   and validators by domain. Include tests and Web stores. Distinguish values we
   define from external protocol values and deliberate invalid inputs. Track style
   separately from file moves. Check new code immediately.
2. Once the relevant files have moved, pin accepted and rejected wire values in
   tests. Give each set of states, reasons or actions one documented owner.
   Derive the type, validator and branches from it. Preserve event names, persisted
   values, permission checks and responses. Return the checked domain type
   or `Promise<void>` when the caller only needs completion. A lost message
   reply can leave the send outcome unconfirmed. Keep its existing wire value
   if one is stored. A string literal such as `'unknown'` is separate from
   the TypeScript keyword.
3. In separate commits, extract types, name work steps, simplify conditions and
   group imports. Keep the local package test directories and NodeNext extensions.
   Use documented `as const` values for string categories. The Node loader strips
   types and cannot run TypeScript enums. Keep published function names stable.
4. Start with completed libraries and their Web consumers. Continue through the
   remaining domains, then the app entry points and test helpers. Check literal
   use in templates too. Run each package's tests, typecheck and lint, compare
   wire fixtures independently and review remaining literals before closing it.
   Run the repository checks and live journeys after integration.

## 1. Automatic checks

Install the guards before moving code. Apply the receipt extraction only after the
relevant structure has moved.

1. Scan product source in every app and library. Track the shared history reader
   through renamed imports and exports. Allow a count to follow a file with unchanged behaviour
   once, only when its old path goes away. Reject added reads, a higher total,
   copies, unrelated transfers and changes to replay exemptions.
2. After the structural moves, share the comparison in `libs/projections`. A missing or behind position means
   applying. Equal or ahead means applied. Migrate all eight callers in Server.
   Keep the queries, identities, access checks and reply fields local.

| Under `apps/server/src/` | Detail to preserve |
| --- | --- |
| `chat/state.ts:206` | Keep the separate check for current access. |
| `assistants/routes.ts:130` and `providers/routes.ts:202` | Preserve creation and change checkpoints. |
| `models/access-changes.ts:265` and `members/group-routes.ts:68` | Compare with the saved operation. |
| `members/roles.ts:154` | Use the later role or appointment position. |
| `members/invitations.ts:244` | Keep the case that needs no projection. |
| `members/ownership-routes.ts:110` | Preserve the separate confirmation and identity check. |

Leave the multi-table rules in [the budget choice reader](../../libs/budgets/choices/src/budget-choices.ts), `models/access-routes.ts:227`
and `integrations/access-reads.ts:48` intact. Overview, participation and bridge
answer different questions. Check lost replies and retries by command ID.

Before the library moves, enforce the [package order](dependencies.md#allowed-library-imports)
and public exports. Include infrastructure in dependency-cruiser. Check event
writers against [the map](area-map.json) and forbid new Web component requests.
Track existing exceptions by site so existing files cannot gain new violations.

## 2. Record and Permission

Move `data`, `envelope` and `history` to Record. Preserve silo checks, conversation
closure, order, deadlines and existing read limits. Move `provider-routine-presence.ts`
to Projections. Move `memberStateTypes`, `DecisionGrants`, `DecisionGrantRow` and
`authority.ts` to Authz. Keep catalogue renewal and the policy summary in Authz. Leave the timed history
read with Memory preparation. This preserves the original call at
`libs/models/src/authority.ts:9` without importing Models from Authz. Pin renewal,
stale access and expiry.

## 3. Isolation and Server imports from Ops

Move address policy, client hello and egress guard into Isolation. Move service
protection out of scripts for Computer entrypoint and bridge and Server main.
Share the deployment readiness reader used by models-main and personal-memory-tools.
Update both Dockerfiles and the image checks. Remove all seven
[Server imports from Ops](dependencies.md#server-imports-seven-times-from-ops).
Extract the operation and leave launch and shutdown in the app. Test resume, pause,
poll, close and recovery. Do not extract Projector or Dispatcher on a calendar.
Split only if a caller needs it. Keep replay free of live jobs.

## 4. People and access

Move membership, group decisions, grants and effective access with their guard
functions. Keep HTTP session selection in Server at `members/guard.ts:4` and pass
the selected facts in. Pass the required model facts at `shared-admission-access.ts:3`.
Extract `GroupOptions`, `OnboardingOptions`, refusal values, `LiveViewOptions` and
`ModelAccessOptions` beside their consumers. Keep the HTTP response in the app.
Test removals during writes, role changes, invitations and departure replay.

Keep the [personal assistant ID](../../libs/people/main/src/membership/personal-assistant-id.ts)
with membership in People. It depends only on the silo and member ID. Models
needs it to check grants, Agents to verify the welcome assignment and Computers
to create the same assistant. Putting it in Agents as originally listed in the
[source inventory](backend-moves.csv) would make Models depend on a later
library that already uses Models. The ID alone grants no access.

People also identifies the [original participants](../../libs/people/access/src/initial-joins.ts)
in a chat. Both Models and Conversations need those joins. Conversations
chooses [where visible history begins](../../libs/conversations/participation/src/participation.ts)
and checks current access. Models passes the saved side chat to
[People](../../libs/people/access/src/shared-admission-access.ts)
to recheck participation before admitting delegated work.

[Server](../../apps/server/src/members/guard.ts) reads the cookie, checks Origin and
sets the response headers. [Conversations](../../libs/conversations/participation/src/member-session.ts)
ties the member to the organisation and checks chat access. The original inventory
placed both checks in People. That would require People to import Conversations,
which already uses People for membership and refusals.

## 5. Conversations and Files

Move participation and turn checks with Conversations. Keep `chat/groups.ts` and
`chat/budget-refusal.ts` there. Separate facts about a turn from publishing a file.
[Chat context](../../libs/conversations/sessions/context/src/context.ts) returns
a [fixed disabled status](../../libs/conversations/sessions/context/src/memory-admission.ts).
This is the message for a chat with no Memory access. Keep it with the response
until Server can supply an actual Memory decision. Conversations can rebuild
the facts recorded for a turn through the [shared Memory readers](../../libs/memory/main/README.robot.md#shared-readers).
Keep History, Recall and Changes out of Conversations. They already depend
on it to check source messages and turns. Server supplies their answers to
[turn credentials](../../apps/server/src/chat/credentials/turn-credentials.ts).
The [route dependency](dependencies.md#how-the-model-process-reaches-the-upload-routes)
has been removed. Keep the model process free of public route imports when extracting
the private listeners. Keep the turn schema shared. Test child
turns, uploads, refusal after access loss and archive recovery without duplicate events.

### Files in a conversation

[Server](../../apps/server/src/files/README.md) checks the session and starts
the inspection worker. [Submission](../../libs/files/submission/README.md)
checks access, recognises retries and records one outcome. Keep the checks
for an uploaded file separate from the checks for a Computer receipt.

```mermaid
flowchart LR
  server["Server · file requests"] --> submit["Submission"]
  server -->|start worker| inspect["Inspection"]
  submit --> scanner["Scanning · virus check"]
  submit -->|clean bytes only| storage["Storage · private objects"]
  submit -->|conditional append| log["Conversation events"]
  bridge["Server · chat bridge"] -->|existing history| delivery["Delivery · saved receipts"]
  server -->|visible paths| delivery
```

[Delivery](../../libs/files/delivery/README.md) checks the rows the chat
bridge already read. Only a receipt for the same upload and Computer can
skip a transfer. An absent receipt still requires the digest, access and
Computer control checks before any bytes are sent. Keep the replay tests
for older receipts and for a Computer that kept an existing file.

### Sending a tool offer

[Conversations](../../libs/conversations/tools/src/tool-delivery.ts) decides whether
a session can receive an offer and reuses it on repeated delivery. The
[tool offer package](../../libs/tools/offers/src/README.md) selects reviewed
definitions and checks account access. The installation check for private definitions
belongs with that selection. Its only other caller collects deployment evidence.
This keeps the check outside Memory and avoids a dependency from Tools to Memory.
Server still supplies the connection. The agent uses the gateway to make a call.

Both credential release and dispatch in Models check whether access changed
since approval. [Authz](../../libs/authz/tools/src/mcp-position.ts)
allows other calls to start on the same tool server during that interval.
A policy change still stops the call.
[Isolation](../../libs/isolation/network/https/src/remote-https.ts) checks the
network addresses and connects to a checked address for Models and Tools.
[Models](../../libs/tools/mcp/dispatch/src/mcp-dispatch-request.ts) still distinguishes
an unsent request from one that may have reached the tool. Moving these shared
checks into Tools would make Models depend on a library that already uses it.

The inventory puts gateway preparation and call checks in Tools.
[Tool policy](../../libs/tools/mcp/policy/src/mcp.ts) imports
[`gatewayAdmission`](../../libs/tools/gateway/publication/src/gateway-admission.ts),
which checks the [saved routes](../../libs/tools/gateway/publication/src/gateway-generation.ts).
The [dispatcher](../../libs/tools/mcp/sender/src/mcp-dispatch.ts) also checks the
acknowledgement before sending. Keep both checks in Models so
[Tools](../../libs/tools/gateway/README.md) can use the same
saved routes for delivery without a reverse import.

### Starting a side conversation

The pinned inventory proposed Conversations for all of `chat/child-start.ts`.
The [start operation](../../libs/computers/lifecycle/src/child-start.ts)
calls `turnCommand`, which saves the computer event. Moving it to
Conversations would create a cycle. Computers owns that operation and
calls [Conversations](../../libs/conversations/admission/main/src/admission.ts)
for eligibility. The private listener supplies the operation to Models.

The inventory also puts delegated work in Conversations.
[Native call checks](../../libs/models/decisions/native-delegation/src/native-call-check.ts) in Models
import [the checks for the root and parent turns](../../libs/models/decisions/native-delegation/src/descendant-admission.ts).
Keep these checks in Models because Conversations already depends on it.
[Conversations](backend-moves.csv) still owns the `delegation.started` record.
Move its writer there when Models can verify the saved start without importing
Conversations. Recording a start does not enable the native call.

### Checking a signed turn and its network access

The [signed turn check](../../libs/authz/turns/src/turn-binding-check.ts)
compares a token with the saved start and the current computer. The current
Decisions handler and native model calls both need this check. Putting it in Conversations as originally
planned would make Models depend on a library that already uses Models.
Authz checks the supplied facts without reading the conversation again.

[Isolation](../../libs/isolation/network/egress/src/egress-domains.ts) reads the
saved destination list from the event store. This keeps the network rules together
and avoids a dependency from Models back to Computers. The
[admission check](../../libs/models/decisions/egress/src/egress-admission.ts)
still decides whether this turn may use that destination.

## 6. Five service deployments

The [runtime diagrams](../../ARCHITECTURE.md#agent-gateway-and-approver) and
[target folders](../../ARCHITECTURE.md#proposed-application-files) supersede
the combined `apps/decisions` destinations in the [original file map](backend-moves.csv).
Deploy each service in its own Pods. **Admin API and Approver must scale
horizontally independently of Web Server and each other.** Keep exactly one
active budget writer per silo, including during upgrades and recovery.

| Target | Owns |
| --- | --- |
| `apps/server` | Web Server handles member requests and keeps the connections to agents on their computers. |
| `apps/admin-api` | Ingress routes admin requests directly here. The `permission-setter` domain validates and records authorised policy changes. |
| `apps/agent-gateway` | Accept permission requests from callers. Only agents can submit model and MCP calls. Enforce the answer before forwarding traffic. |
| `apps/approver` | Answer runtime permission checks only for Agent Gateway. Check the relevant policy and its freshness against saved events. |
| `apps/budget` | Hold the writer lease. Reserve funds, record final admission and settle or recover each charge. |

### Separate the current paths

The [Admin API](../../apps/admin-api/README.md) serves model grants, tool grants
and website permissions on a local listener. The [replica check](../../apps/admin-api/test/permission-setter.test.ts)
repeats the same command on another port and checks a demotion before OpenFGA
catches up. A second test starts a separate Node process, saves a setting and
reopens it read-only after shutdown. The [chart](../../infra/package/chart/templates/admin-api.yaml)
now defines an independent replica count, a private Service and a policy allowing only
Web to connect. Backup and restore check every writer.

The [website permission fixture](../../infra/dev-stack/test/website-permission.ts)
starts Gateway and Approver alongside the test's Admin API in one process.
Each of the two private connections uses mutual TLS and a separate pair of roles.
An approved write needs the same member and ownership positions at both ends.
Keep the original deadline while checking them. The [listener tests](../../apps/admin-api/test/permission-setter.test.ts)
repeat a saved change through a second Admin API listener and refuse the retry
if either private service stops. Verify both service names, certificate rotation,
refusal and replay across Pods before routing admin traffic. Installed website,
model and tool settings still use their existing local checks.

The [private launcher](../../infra/dev-stack/private-services.ts) connects
[Budget](../../apps/budget/README.md), [Agent Gateway](../../apps/agent-gateway/README.md)
and Approver. Budget holds the lease and starts the writer. The gateway
app owns the local relay listener and [starts the binary](../../apps/agent-gateway/src/main.ts).
The [models process](../../apps/server/src/models-main.ts) still controls
when the gateway starts and stops.
The [Approver listener](../../apps/approver/src/main.ts)
opens a loopback socket. Its [test](../../apps/approver/test/decision-listener.test.ts)
checks that shutdown closes unfinished requests. The
[handler](../../libs/models/decisions/handler/src/decision.ts) still uses the in-process
budget actor. Agent Gateway now owns the [MCP receiver](../../apps/agent-gateway/src/tool-listener.ts)
and gives the handler only the operations to issue a permit. The two ports
share a process until a permit can be checked safely across replicas.

Personal key approval has its own [process](../../apps/approver/src/personal-main.ts)
and [Deployment](../../infra/package/chart/templates/approver.yaml). Gateway sends
the reference and final confirmation on one mutually authenticated connection.
An interrupted exchange cannot move to another replica. Verify the independent
replica counts and certificate rotation on a fresh installation before treating
this path as qualified.

1. **Route admin traffic separately.** Authenticate admin commands at Admin API.
   Check the right to change policy through Agent Gateway. Record the accepted
   change as a conditional append to its owning stream. Every Approver replica
   reads the saved policy and verifies the relevant stream positions. Refuse
   access if freshness is uncertain. Neither Web Server nor the setter calls
   Approver directly. Reuse the silo event log without adding another database.
2. **Separate permission from execution.** Require a permission check through
   Agent Gateway before a protected action. The owner performs that action.
   Server sends `/budgets`, `/providers/verify`, `/personal-plan` and
   `/child-start` to [Agent Gateway](../../apps/agent-gateway/src/commands/README.md).
   Approver rejects all four paths. The gateway still invokes each owner in the
   same process. Preserve the admission and retry checks across Pods when the
   writer and the permission checks run independently. The worker sends
   `/maintenance/prepare` to [Agent Gateway](../../apps/agent-gateway/src/maintenance-listener.ts).
   Approver rejects this request.
   Routines can ask for permission when reopened. Approver must never depend on
   the scheduler, routine callbacks or Routines code.
   Keep the paid provider test. Admin API may request a test with explicit
   consent. A [dedicated verification agent](../../ARCHITECTURE.md#how-an-administrator-tests-a-provider)
   owns the fixed request. Agent Gateway must reject a changed prompt, a stale
   provider revision, an invalid permission or a missing budget reservation
   before sending. Check that a retry cannot produce a second send or charge.
   Keep reachability and skipping the test separate from a successful answer.
3. **Keep traffic with the gateway.** Preserve the separation between permission
   and dispatch during startup and catalogue changes. [Server](../../libs/tools/credentials/personal/README.md)
   owns key settings and rotation. It now sends an unsaved candidate to
   [Gateway](../../apps/agent-gateway/src/credentials/README.md) over mutual TLS.
   Keep the [agent-only MCP path](../../ARCHITECTURE.md#who-sets-a-personal-mcp-key-and-who-uses-it)
   when separating Pods. The agent receives the name of the reviewed identity
   tool. Approver receives the member and connection reference. Only the adapter
   attaches a key. Check revocation during verification and before saving,
   refusal of a different endpoint and absence of raw keys in logs and events.
   Agent Gateway now owns both
   [catalogue refresh](../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts) and the
   [installation worker](../../apps/agent-gateway/src/discovery/install-worker.ts).
   It reads registrations from the event log and opens no public port. Preserve reviewed destinations, credential
   isolation, approvals and the final access check before a send.
4. **Separate settlement and recovery.** The current
   [worker](../../libs/budgets/writer/src/settlement-handler.ts)
   sends saved references to [Budget](../../apps/budget/src/settlement.ts)
   at `/settle` and `/computer-lost`. Approver returns 404 on both paths.
   Keep the dispatcher's private route to Budget when separating the Pods.
   The [writer](../../libs/budgets/README.md) checks the original
   evidence and applies a charge only once. Replay restores its holds, limits and
   charges. [Projections](../../libs/projections/budgets/README.md)
   rebuilds the spending views. Neither replay nor settlement can enable a send.

The [private request reader](../../libs/models/decision-request/README.md)
applies the same size limit to the Approver, the gateway tool listener and
personal provider requests. The [private reason codes](../../libs/models/decisions/refusals/src/decision-refusal.ts)
also serve the [tool dispatcher](../../libs/tools/mcp/sender/src/mcp-dispatch.ts).
Only the checks for a public reply decide which reasons a caller may see.

### Cross-replica checks

The [Gateway issuer](../../libs/tools/mcp/sender/src/mcp-dispatch.ts) owns the
permit and its final checks. The [consumer](../../libs/tools/mcp/dispatch/src/mcp-dispatch-request.ts)
receives only a function that takes one permit before reading the body.
The issuer removes it synchronously. Two listeners can share a live issuer
in the same process. A replacement process has no record of its permits.

For independent scaling, verify that a receiver in another Pod can claim
the exact permit once without copying the issuer’s private checks or key.
Preserve a single conditional admission for the exact call, body and destination.
An uncertain outcome must never cause a second send.

The [dispatch start check](../../tests/integration/models/mcp/test/dispatch-start.test.ts)
already rejects recovered and incomplete receipts for a published tool. This
protects the final send. Preserve the [upload checks](../../tests/integration/models/mcp/test/dispatch-start.test.ts)
when sharing permits. Two replicas must agree which request consumed the
permit before either accepts the body, even when the first upload fails.

Before cutover, exercise these cases on a fresh installation.

- Scale Admin API and Approver separately while an agent remains connected to
  Web Server. Stop Web Server and verify the admin ingress route still reaches
  Admin API. Deny direct permission requests from every client except Agent Gateway.
- Submit the same admin change to two replicas. Verify one saved outcome. Revoke
  access on one Admin API replica, then send the next request through a gateway
  to a lagging Approver. It must catch up and refuse, or refuse while behind.
- Issue a permit through one replica and complete the authorised request through
  another. Race two consumers and observe at most one dispatch. Try a changed
  body, destination, expired permit and revoked grant. None may reach a tool.
  Replace the issuing replica and verify that old or consumed permits cannot
  be revived. Do not replay a call after a lost reply.
- Reserve a paid call. Deliver its saved settlement twice, then recover the
  budget writer and rebuild the views. Verify one charge in integer euro cents.
  Confirm that a free tool call still requires permission and a budget stop
  cannot be bypassed by changing replica.

### Packaging and rollout

Replace the loopback and Pod identity assumptions in
[model settings](../../infra/package/model-settings.ts) and the
[application chart](../../infra/package/chart/templates/apps.yaml).
Set up separate ingress routes, private service addresses, network rules,
independent readiness checks, a shared rotating Memory generation, provider
storage, startup files and replacement ordering. Keep the gateway configuration,
usage files and cursor with their owner. Check worker settings, packaged
discovery and the service addresses before changing any live traffic.

The packaged identity listener already accepts an encrypted request from Server.
The default installation still lacks the connection secret store, so a member
cannot save a personal MCP key. Keep the configuration and profile lock on Server.
Give only the adapter for the approved MCP access to the stored credential for
that call. Never mount the keyring in shared runtime settings or give it to
Budget or Approver. Exercise a new connection, a rotation, a failed check and
the first permitted call after an upgrade. Confirm that a failed rotation leaves
the prior connection usable and that a read-only restore cannot save a key.

Check the [Server launch command](../../apps/server/package.json), development
[stack](../../infra/dev-stack/stack.ts), [secondary launcher](../../infra/dev-stack/secondary-models.ts)
and [Compose override](../../infra/dev-stack/compose.secondary.yaml).
The [Stage B entry point](../../infra/dev-stack/stage-b-entry.ts) and
[live check](../../infra/dev-stack/stage-b-live.ts) read the original source.
Update their [network overrides](../../infra/dev-stack/stage-b-launch.ts) with
the code they replace. Refuse a run if those guards cannot be installed.

Update the Docker context, chart, bootstrap, model qualification, scheduled backup,
restore and pilot update together. Test both development and packaged launchers.
Exercise agent-only model and MCP calls after independent restarts. Verify the same
silo can recover and roll back the deployment without running two budget writers.

## 7. Agents, Computers, Tools and Secrets

Extract agent settings and computer lifecycle. Extract credential storage before
Tools imports Secrets. Tools owns account choice, the release workflow, OAuth
configuration, retained access, revoke material, gateway publications and Memory
tool policy. Keep `gateway.ts`, budget-dependent egress and decision conversation
summaries in Models. Use caller-supplied facts or lower types at
`egress-admission.ts:9`, `egress-capability.ts:16`, `gateway.ts:4`,
`memory-context.ts:18`, `memory-preparation.ts:1`, `chatgpt/credentials.ts:8`,
`chat/access.ts:12` and `chat/credentials/turn-credentials.ts:1`. Verify revocation, approval
consumption, configuration updates and agent isolation. Never expose credentials
in events. Keep the parked features off.

The [source inventory](backend-moves.csv) puts the
[pause deadline](../../libs/computers/control/pausing/src/bridge-pause-time.ts)
beside the [pause writer](../../libs/computers/control/pausing/src/bridge-pausing.ts).
The [bridge](../../apps/server/src/chat/bridge/bridge-control.ts),
[watcher](../../apps/server/src/chat/bridge/bridge-deadline.ts) and writer use the
same first observation. Server keeps the socket, polling, shutdown and
[supervisor command](../../apps/server/src/computers/desktop/stop-executor.ts).
[Control requests](../../libs/computers/control/main/README.md) check who may take
over. [Writer leases](../../libs/computers/control/leases/README.md) limit how long
each writer keeps control. [Viewing](../../libs/computers/viewing/README.md)
covers read-only access.

The [source inventory](backend-moves.csv) marks `integrations/startup-credentials.ts`
as **Keep** in Server. That file only checks the declared credential contract
and the image digest. Both [registration](../../libs/tools/catalogue/main/src/registration.ts)
and the [startup review](../../libs/tools/credentials/startup/src/hosted-registration-review.ts)
need the same answer. The [check](../../libs/tools/credentials/startup/src/startup-credentials.ts)
therefore lives in Tools with the startup review. Server keeps the HTTP routes.
Agent Gateway runs the [installation worker](../../apps/agent-gateway/src/discovery/install-worker.ts).
The worker reads the original registration. Tools records any refusal against it.

The [hosted image handler](../../libs/tools/hosted/registration/src/hosted-image-check.ts)
checks the saved attempt and restores jobs in Catalogue. Its recovery query
still names the image queue and matches its payload to the saved event.
The inventory proposes moving shared recovery into Handlers. Keep these checks
together until a shared operation can preserve both the job and receipt checks.
[Ops](../../apps/ops/src/dispatcher/hosted-image-inputs.ts) supplies the private settings.

The inventory keeps the [tool explanation route](../../apps/server/src/integrations/access/explanation-routes.ts)
in Server. Server checks the session, origin and query and limits the wait.
[Catalogue](../../libs/tools/catalogue/explanation/src/tool-explanation.ts) checks
the viewer and the requester’s grants before loading private tool rules.
Only the route can call these operations. The four helpers for reading
grants, policy and revision details stay inside Catalogue.

The inventory groups approval code under `libs/tools/main/src/approvals/`.
[Approvals](../../libs/tools/approvals/README.md) is a peer package like
Catalogue and Accounts. Tools exposes the original call status to Server.
Approval writes still share the Models checks used during a decision.
Models supplies the same activity and timestamp helpers to the status reader
so it does not have to import Tools.

## 8. Memory and Routines

[Memory maintenance](../../libs/memory/maintenance/README.md) checks
the original nightly request and the member’s permission to use its assistant.
[Nightly history](../../libs/memory/maintenance-history/README.md) handles the
separate read of earlier choices. The inventory calls for separating the
allowance from these checks.
Today the [model process](../../apps/server/src/models-main.ts) supplies a budget
actor that repeats the check before committing the allowance. Keep eligibility
with Memory. In the target, request permission through Agent Gateway and keep
the allowance write with Budget.

[Memory access](../../libs/memory/main/README.md) belongs in the shared package.
[History](../../libs/memory/history/README.md) and
[Changes](../../libs/memory/changes/README.md) both need the scope check.
[Change access](../../libs/memory/change-access/README.md) uses the history
reader for source messages and confirms permission for corrections and deletions.
Keep History independent of Changes to avoid a cycle.
Ops runs [cleanup](../../libs/memory/cleanup/README.md) against saved
corrections and deletions. It does not need the command handlers.

### Shared readers for Memory and Models

Models needs the saved access and scope events, the revisions of facts and the
record of facts loaded into a turn. History and Recall both use Conversations,
which imports Models for turn admission. A direct dependency from Models to
either package would close that cycle.

1. Share the four fields of `ParticipationOptions` through People. Keep the two
   type names exported by Conversations. Memory can then use the same fields
   without importing the code that starts turns.
2. Use [access history](../../libs/memory/main/README.robot.md#shared-readers)
   for stored events up to a checked position. Use
   [recorded facts](../../libs/memory/recorded-facts/README.md) for the
   supporting revisions and facts supplied to a turn. This package cannot
   import Models or Conversations. The [history tests](../../libs/memory/main/test/README.md)
   cover reuse, deadlines and silo boundaries. Keep checks for reading a message
   with Conversations.
3. Verify that a newer event invalidates an earlier result, that a withdrawn
   fact cannot reach a turn and that rebuilding a projection still gives the
   same answer. Keep the existing history limits and deadlines.

### Checking the signed request for a Memory tool

Models checks whether an agent may use a tool. Server receives the signed
request at the [Memory endpoint](../../apps/server/src/memory/mcp.ts).
Both sides need the same description of the request and turn. The Computer
also checks the turn identity before adding an initial block to its input.

1. Limit the verifier's request type to the body digest, operation, scope,
   method and the two ids it compares. Keep the parser in Models for now.
   Derive the tool names from the [Memory catalogue](../../libs/events/memory/catalogue/src/memory-recall.ts).
2. Keep the verifier and its declarations in [signed requests](../../libs/memory/tools/README.md).
   Preserve its key selection, issuer, audience, lifetime and request checks.
   Use the existing clock tests against the new entry point. Models still
   checks current rights. Server still decides when to consume a request.
3. Use the same eight fields for the identity in Models, Recall and Computer.
   Compare the emitted JavaScript before and after replacing duplicate types.
   Test refusal for a different thread, scope, generation or request body.

### Checking access before and after delivery

[Initial delivery](../../libs/memory/initial-delivery/README.md) checks
membership and the active turn, selects a small preview and records which
revisions the turn received. Keep the first input separate from later
Recall pages. Neither package needs to load the commands in Changes.

[Turn privacy](../../libs/memory/turn-privacy/README.md) checks later
changes to the loaded facts and the member’s access. It verifies the
cause and records a withdrawal before Server sends Stop to the matching
turn. This package also checks whether reports may include private output.
It imports neither Changes nor Recall. Server owns the polling interval
and the live connection.

```mermaid
flowchart LR
  server["Server"] -->|writes and retries| changes["Changes"]
  server -->|first private input| initial["Initial delivery"]
  initial -->|checks the selected revisions| history
  server -->|later pages| recall["Recall"]
  server -->|checks revised facts and reports| privacy["Turn privacy"]
  privacy -->|confirms the saved turn| conversations
  changes -->|checks sources and permission| checks["Change access"]
  checks -->|checks a cited message| history["History"]
  changes -->|checks the current fact| history
  toolWrites["Tool writes"] -->|checks the original turn| agentEvidence["Agent evidence"]
  toolWrites -->|saves with the original rights| changes
  agentEvidence -->|verifies the proof| recall
  changes -->|reserves a place and reads the input| admission["Write admission"]
  changes -->|checks for a previous attempt| commandRecovery["Command recovery"]
  recall -->|checks the page position| history
  changes --> access["Memory access"]
  recall --> access
  history --> access
  changes -->|reports timings| operations["Operation logs"]
  recall -->|reports timings| operations
  access -->|times history reads| operations
```

[Memory operations](../../libs/memory/operations/README.md) measures history
reads, locks and appends. It also reports the reason for a refusal. Changes
and Recall share the same labels without either depending on the other for logging.

Keep source conversation checks in Conversations. Supply the four fields
shared with People. Server's chat provider settings stay in Server.

Search by meaning awaits #1304. Keep exact search and existing privacy controls.
Preserve Memory progress and resume it immediately after cleanup. Routines stay parked until the
owner reopens them. Do not create an empty package. Supply the missing facts at
`catalogue-authority.ts:1,2` and `tool-authority.ts:2` without upward imports.
Test invalidation, isolation, search results and restart. When scheduling resumes,
also test budget stops and idempotent recovery.

## 9. Assistant identity

Owner decision, 24 December 2026. This replaces the earlier plan for a package
under `personal/`. Start after the other clean-up work in this plan. Until then,
leave the survey and persona files where they are. Create `libs/agents/identity`
beside [shared assistants](../../libs/agents/shared/README.md) and
[personal onboarding](../../libs/agents/personal/onboarding/README.md).
An identity belongs to an assistant. A member can return to the survey and
reshape it at any time, while onboarding happens once.

| Owner | Responsibility |
| --- | --- |
| `libs/agents/identity` | The survey, the draft made from its answers, persona revisions, approval, encryption and size checks. Read the approved persona when a turn starts. |
| `libs/agents/personal/onboarding` | The choice to skip setup, the next step after sign-in and the welcome with its recovery. It imports Identity, never the reverse. |
| `apps/computer` | The [base soul](../../apps/computer/src/prompts/soul.md) and the [session file](../../apps/computer/src/codex/assistant-brief.ts) that combines it with the approved persona. |

The [saved history](../../libs/agents/personal/onboarding/main/src/history.ts)
combines survey, persona, skip and welcome events. A survey change also clears an
unfinished welcome. Moving the folders alone would make the two packages import
each other.

1. Pin survey edits, approval, stale revisions, retries, a restart, a skip and
   removal of the member during a read. An earlier approval and a completed
   welcome must survive a restart. A member without an assistant can still
   complete the survey.
2. Separate the history. Identity reads survey and persona events. Onboarding
   reads skip and welcome events and applies survey changes to an unfinished
   welcome. Both compare commands with the same latest onboarding position in
   the member's stream. Keep the time limits and add no whole-stream read.
3. Move the survey and persona code and their commands. Keep one conditional
   append to the personal stream for each command.
4. Let callers read an approved persona by assistant ID. Only the member's own
   personal assistant has one today. Return none for every other assistant and
   keep the saved data in the member's stream with the member's key.
5. Update the callers in Server, the package guides, the
   [package graph](workspaces.md) and the [area map](area-map.json). Review the
   access checks separately.

Keep the event names, API routes, contracts in
[Protocol](../../libs/protocol/agents/onboarding/README.md), saved data and
screens unchanged. Personas for shared assistants, several personal assistants
for one member and suggested persona changes are new features. Each needs an
approved spec first.

## Web changes alongside features

The Angular build, both TypeScript projects and test discovery include
`apps/web/state/`. Survey, persona review and welcome chat share the
[progress request](../../apps/web/state/onboarding/progress/onboarding-progress.store.ts).
Each store supplies its own [reply check](../../libs/protocol/agents/progress/README.md).
Persona review keeps editing, approval, restart and status recovery together so
that a missing reply cannot lose the pending command.

For each remaining screen, follow the [Web layout](../../ARCHITECTURE.md#web-application).
Move its component, template, styles and tests together before extracting state.
Keep the existing entry decisions and feature availability. Verify the component
and its store with both test filename patterns. Defer a browser settings package
until a real public setting needs one.
