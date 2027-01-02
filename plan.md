# OpenCrane 2: plan

This file holds the current plan only. When a phase is done, record the evidence in a short changelog entry and cut the detail from here.

## Goal

Reach the MVP defined in the [product contract](docs/product/product-contract.md) and the [user stories](docs/product/user-stories-workspace-and-conversations.md): an employee signs in, gets useful work done by an assistant with company tools and knowledge, reviews consequential actions, collaborates in a group, and returns later without losing work. Administrators control members, tools, models, permissions and spending. The [27 September decisions](docs/product/accepted-decisions-2026-09-27.md) apply: EUR monthly budgets updated from reported usage (revised 13 December 2026), per-tool Allow automatically / Ask / Block, paying-group attribution and fresh test qualification.

**Constraint:** keep the architecture as simple as possible and reuse open-source components everywhere; see the [system map](README.md) for current parts and the [target design](docs/architecture/target.md) for planned parts.

## How work runs: nightly agentic cycles

Follow the [engineering standard](docs/process/standards.md) for the full review and evidence contract.

- **Night.** Take ready issues with acceptance criteria and decisions made. Up to three builders use separate worktrees and assigned files. A feature lands in slices and each ticket has limits ([delivery rules](docs/process/standards.md#delivery-rules-finish-before-you-start)). Each slice has a development branch and a well-described PR (Why / Functional outcome / Architecture / Evidence / Not in this PR). The orchestrator merges serially after gates, independent review by a different model and green CI. Small fixes go inside the slice's PR; never add co-author or AI attribution.
- **Review.** At most two passes: review the actual diff and evidence, then verify fixes and batched disputes. If blockers remain, hold the change for the owner's decision; never reset the count by renaming it.
- **Morning (human, about 1–2 hours).** Review results, resolve held blockers and decisions, and ready new issues.
- **Every day (agent).** Run `infra/dev-stack/up.sh --fresh` and its core journeys on the developer box (computers use the existing k3d cluster); the results go in the deploy ledger.
- **Occasionally (human + agent).** Run a fresh production-like qualification install on a managed cluster. A capability is done only on a ledger PASS.
- **Weekly (human + agent).** Run journeys on a fresh dev stack and record the results; Phase 5 adds Helm-installed silos. Source is ready with green checks and an explicit remaining live-qualification issue; a capability is done only on a live journey PASS.
- **Feature PRs.** One PR per slice, at most five slices per feature, stacks at most two, no consolidation PRs. At most six feature tickets are in progress at once.
- **Always.** Run `lint`, `typecheck`, `test` and `check:events` before landing and on `main`, plus the separate web build/tests. Repair or revert a failed combined result before landing more. Never turn an untested condition into PASS.
- **Discipline.** Every change follows [make it work, then make it right](docs/process/standards.md#engineering-discipline-make-it-work-then-make-it-right): reuse before writing, test first, then clean the touched code before review.
- **Commits.** One emoji plus a plain sentence; no co-author line or AI attribution. Decisions belong in issues with a needed-by date.

Plan small releases around related user outcomes. Use the
[release and evidence rules](docs/process/standards.md#release-planning) when choosing
what can ship together.

## Domain cleanup

Owner decision, 23 December 2026. Pause the pilot to restore our ability to
validate the code. After any repair of main, follow the [domain migration](docs/architecture/migration-plan.md).
Use separate worktrees for parallel builders on this cleanup and integrate one
change at a time. Review each access check move independently. Its behaviour
must stay the same. Recorded reads may follow a file once. During a move, only
change import paths, split imports with unchanged bindings and add JSDoc.
Move whole declarations verbatim in separate structural commits when a file
combines several responsibilities. Prefer extracting the exact fields the
consumer needs when an application type covers unrelated work. Commit that
type change separately and verify that it leaves the emitted JavaScript
unchanged. Generalise methods after the structural moves. Never increase the
total number of whole-stream reads. Keep npm workspaces and dependency-cruiser.
Reconsider build tools only after Models is split and only if CI time is a problem.

Import each operation directly from its owning module. Keep `main` only for
code that serves the domain itself. A library can hold as
many files as its purpose needs. Keep at most five files in an application folder. Follow the
[quality checks](docs/architecture/migration-plan.md#repository-quality-checks)
before reporting progress. File moves alone cannot establish that a domain is ready.

Deploy **five services per silo** in separate Pods. Ingress routes ordinary
requests to Web Server, which connects users to agents. Admin clients reach
Admin API directly through ingress. Both Admin API and Approver must scale
horizontally independently of Web Server and each other.

The `permission-setter` domain in Admin API records authenticated policy changes
in the silo event log. Approver uses the saved policy and must establish that
it is current before granting permission. Only Agent Gateway may call Approver.

Every protected action needs permission through Agent Gateway. The owner of
the action carries it out. Routines is a caller, never a dependency of Approver.
Only agents initiate model and MCP calls, always through Agent Gateway. Budget
holds the sole writer lease and records reservations and settlements in the
silo log. See the [service boundaries](ARCHITECTURE.md#agent-gateway-and-approver)
and [migration checks](docs/architecture/migration-plan.md#6-five-service-deployments).
These boundaries supersede the earlier combined decision service described below.

Keep existing Memory progress, including the search proposal on
`feat/postgres-vector-memory-plan` at `f44219296`. Resume Memory immediately
after cleanup. Keep semantic Recall off pending the search decision. Routines
stay parked. Other ticket decisions stay with the owner under #1333.

## Pilot track

Owner decision (12 November 2026). The first goal is one small customer using OpenCrane on an installation that Elewa hosts and runs. When the pilot resumes, it takes priority over other feature tickets ([delivery rules](docs/process/standards.md#delivery-rules-finish-before-you-start)).

**Where the pilot runs (owner, 19 November 2026).** The demo is the pilot: a packaged install replaces the demo on the development box (#1167). People reach it on the tailnet only, by its Tailscale name with Tailscale HTTPS, and never through Funnel. There is no public DNS record or public certificate for now. The goal is a testing base and a group of interested users. The box has no swap; this is accepted and listed as a known gap. The pilot may later move to a small VM: the script that prepares one exists and has passed a dry run only (#1162).

**The pilot journey: what the pilot customer can do.** Sign in with the company account. Chat with a personal assistant that has its own computer. Upload files and get answers about them. Watch the assistant's screen. An admin sets tool rules and monthly budgets. A person approves an Ask. People use one tool server, each with their own credential. Elewa takes a backup every night and has restored one. A new member's first sign-in opens the onboarding survey, and members can save and list personal Memory facts (owner, 26 November 2026, #1195).

**Done so far.**

- The workspace is fit for a customer (#1045, #1046).
- Two people use one tool server in one live run, each with their own key, and each person chooses which assistants may use it (#49, #1105).
- The package runs for real: file storage with the virus scanner (#15), the model provider that an admin connects (#1110), and sign-in tied to the company's own sign-in organisation (#1113, first slice).
- One scheduled backup covers the event log, the database and uploaded files, and a restore into an empty installation passes (#15, #1191).
- Package installs refuse a host with unsafe swap or crash dumps (#366, #1169).
- The pilot went live on the tailnet on 25 November 2026, with test data (#1167). An operator can update a populated installation in place with one guarded command (#1229).

**Still on the track, in this order.**

1. With #1221 merged, the assistant knows who it is, where it runs, what it can use and what is expected, and uses the member's persona and saved Memory facts on the package (owner, 27 November 2026: highest priority). Internet access through the gateway and named software installs are part of that work (owner, 29 November 2026).
2. Finish onboarding and Memory backup and restore (#1195). Saving and listing facts and the first-sign-in survey already work. When #1212 merges, the backup includes the keys and restore re-applies the Memory erasures recorded since the backup. The live test remains in #1245 (owner, 1 December 2026); it has not passed.
3. When #1193 merges, its second slice makes the first chat after an install or update start within 20 seconds.
4. When #1196 merges, My tools lists every added tool and members can request an add-on.
5. When #1241 merges, the pilot update guide matches the passing journey.
6. The pilot is reinstalled fresh on the new version, and the owner goes through the real onboarding with a new invitation (owner, 26 November 2026).

**Pilot security priorities (owner, 15 December 2026).** Prioritise the assistant sandbox,
cluster isolation, the authenticated proxy and egress controls over further scanner investment.
Show users when an update is overdue and let an authorised operator request a normal refresh.
A member can attach a file when the scan finds no malware using an overdue list.
Show the warning. A detection or a failed scan still stops the upload.
See [file checks](apps/server/src/files/README.md).

After the pilot is live, the code merged from 12 to 25 November is brought up to the code-style and writing rules first (#1188; owner, 25 November 2026).

**Off the critical path.**

- The one-night installation on a hosted cluster (#1109): it "should not be a blocker" (owner, 19 November 2026).
- Customer sign-in on a prepared host: one script prepares the organisation's production sign-in and first-owner claim (#1163). DNS, the HTTPS proxy and its certificate are set up by hand. It took over the second slice of #1113.
- An EU server for the pilot: proposed on 25 November 2026 (#1167) and waiting for the owner.

**Parked work.** While a ticket is parked, it carries the `parked` label, loses
`ready-for-agent`, gets no builder time and its code stays switched off.

- Shared-assistant Memory isolation, additional Memory controls and overnight review
  (#97, #98, #99). Personal turn context is already covered by #1221. Reuse the existing
  facts and preference commands in #98. See the [simplification track](#simplification-track).
- Routines (#106, #107).
- Follow-up messages, sharing and delegation (#91, #92, #93). The first group task
  and links back to the original message are active work in #90.
- Taking control of the assistant's screen (#58). The live view stays watch-only.
- Package, Git and web access from the assistant's computer (#61, #62). Internet access through the gateway, with an optional list of allowed domains, is no longer parked: it is part of #1221.
- Tool servers that OpenCrane runs itself from an image (#47). The pilot uses a remote tool server.
- The three-copy event log and the review of bundled image licences (#1112). They moved out of #15, so that #15 holds pilot work only.
- The welcome conversation, persona editing and further admin history (#101, #102, #109). The first-sign-in survey and persona approval are not parked: they run on the package (#1195).

As capacity opens, return #98 alongside #90, then #105 and #47, then #106 and #109.
Stay within six active feature tickets. Pilot work is paused.

On shared group assistants, tool-enabled turns share a disk and browser profile.
Team session uploads remain unavailable. The default restricted chat has no file
or browser tools. See [shared assistants](docs/api/shared-assistants.md).

**Done when** the pilot is reinstalled fresh on the new version after the onboarding fixes, and the owner goes through the real onboarding with a new invitation (owner, 26 November 2026; step 6). This is the current accepted completion bar. The unresolved hosting question is whether to move the pilot to an EU server; it does not change this bar. The pilot does not wait for the Phase 3 and Phase 4 qualification tickets (#63, #110); those still decide when the full MVP is done.

## Workspace and connected apps

Use a familiar task as the starting point. A person can prepare for a meeting, draft a reply or
summarise notes, change the wording and decide when to send. Keep the session panel available
on demand. Keep the current pilot qualification order above. Use the
[workspace journey review](docs/product/workspace-journey-review.md) to check the
handoff from saved preferences to a first reply, app access and recovery. See the
[files and sheets plan](docs/product/files-and-sheets.md) for work with saved outputs.

Before offering a first personal chat, check the current assignment, welcome, model
selection and both use grants. Check the applicable payer's allowance. For company
models, check the minimum spend. Point to a remedy when blocked.
For an invitation without a personal assistant, offer colleague or shared chats.
A saved welcome can stand on its own. Count the first reply only after it arrives.

1. **Find and connect an app.** The workspace opens My tools without losing a draft. Members
   see Microsoft 365 and Odoo first, search the organisation’s apps,
   check whether they have access, request an app or
   connect their account. Show the provider’s requested permissions before sign-in. Offer a link
   back to the exact chat after confirmation. Never retry a message or tool call automatically.
2. **Find and review an integration.** An admin searches the
   [official MCP Registry](https://modelcontextprotocol.io/registry/about) for public remote
   addresses or enters one directly. Show the exact address, including its path. Use the
   existing organisation catalogue for review, publication and grants. A listing confers no
   trust. Keep access to private listings and requests local. No background imports.
3. **Support ordinary servers (#1111).** Keep review information inside OpenCrane. Bind the
   operator’s assessment of cost and effects to the reviewed endpoint and exact tool revision.
   Pause on changes. Discovery now distinguishes sign-in from access refusal. Add a reviewed
   sign-in path for protected discovery. Test public and protected servers with two users, drift and revoked
   access. Preserve the [dispatch guarantee](docs/specs/phase-3/p3-6-p3-7-hosted-mcp.md#3-catalogue-capture-drift-and-the-last-dispatch-check)
   until the owner decides which mutable endpoints may accept a weaker check. Keep supplier
   integrations out of the general path (#1052).
4. **Make the payer visible (#1173).** Show the actual monthly euro balance and reset date under
   Account. A missing limits feed must never appear as zero remaining. Company-managed models
   remain company-paid only. A separate personal ChatGPT option requires the member's consent
   and an explicit selection on a new send. Show the model and who pays in chat.
   The usage panel follows that choice. Models sends eligible personal inference
   requests directly to the provider, even at the organisation spending cap.
   Exhausting either allowance never switches the payer automatically. Access and model
   restrictions still apply. All other network traffic and MCP go through the proxy, and
   Memory stays behind the gateway and IAM. See the
   [personal sign-in and usage](docs/specs/phase-3/personal-model-sign-in.md).

The first two journeys, the budget display and the Spending connection controls have
local implementations. A fresh development installation verified private chat,
renewal, usage limits and a deliberate switch of payer with a simulated provider.
Live readings, reset use and broader MCP dispatch remain open. Defer live ChatGPT
registration. Qualify the UI at
1280 and 390 pixels with separate admin and member sessions. Verify cancelled sign-in with a stand-in, the exact return chat, a refused
registration, an unavailable Registry and a second installation.

## Simplification track

Owner direction (29 November 2026), given after two external reviews of this repository and the replies to them:

- "We are way too cautious and are overengineering when it comes to security. Most security risks we should manage are on the periphery and not inside the cluster."
- "Not having forget is not a blocker for memory."

**What this changes.**

- Security work goes first to the edge of a silo: sign-in, the gateway and its rules for outgoing traffic, credentials, who can reach the installation, and backups. Reduce protection between parts inside one customer's cluster where it adds needless complexity.
- On the installed package, personal chats with Memory keep approved tools and save replies
  in the private conversation (#1221). The
  [current chat contract](apps/server/src/chat/README.robot.md#session-settings)
  covers Recall, Remember, Correct and Forget. The
  [October design](docs/specs/phase-4/p4-15-turn-memory.md) opens with a historical snapshot
  from when Memory was disabled and private turns refused tools.
- Reuse the existing personal facts and preference commands for #98. The remaining work
  in #97 concerns isolation on shared assistants. It can proceed when scheduled without
  waiting for a separate decision on the scope of Forget.

**Owner decisions on 15 December 2026.**

- Keep new masked screenshots on the private VPS until issue closure, then review them (#1102).
  Commit only a short record with the tested revision and digest.
- Keep both approval history counts through the MVP. A restore can leave the saved progress
  marker current while dropping a Stop. Revisit the checks after the MVP in #1182 and prove
  completeness before replacing either count. Keep HTTP 409 for a confirmed conflict, 403 for
  refused access and 503 when evidence is unavailable. Recheck access before showing the latest
  state. Keep approvals single-use and never retry a decision automatically.

Use the existing [delivery rules](docs/process/standards.md#delivery-rules-finish-before-you-start), subject to the current cleanup priority. The event store stays the only source of truth.

**Proposal for the owner.** These ideas are not agreed rules or required work for this track.

- Add protection between parts inside a cluster only when a ticket's acceptance criteria require it.
- Change the review rules so a failure needing two independent faults does not block before a feature is switched on for people.
- Shorten pull request CI by balancing its test groups when #576 merges.
- Tidy decision-record status when #1039 merges, and agent notes when #1089 and #1090 merge.
- Remove product imports from scripts when #1058 merges, and tidy the affected libraries when #1059, #1060, #1061, #1062, #1063 and #124 merge.
- Compare a PostgreSQL event log with JetStream ([existing comparison](docs/adr/0007-postgres-event-store-comparison.md)).
- Compare DBOS Transact with the current pg-boss choice.
- Compare Hindsight or Mem0 with the current Postgres memory search.
- Consider Emmett only after its licence is confirmed, as [open decision 2](#open-decisions-owner) requires.

## MCP: version 2026-07-28 only

All network MCP traffic (remote and hosted servers, through the gateway) uses the stateless **2026-07-28** revision only:

- There is no handshake and no session.
- Every request carries its version and capabilities in `_meta`.
- Every request carries method and tool-name headers, so the gateway can route it.

Consequences:

- Registration rejects servers that don't implement `server/discover` for 2026-07-28.
- Codex pins `protocol_version = "2026-07-28"` for the gateway endpoint.
- The gateway rejects other versions.
- The tool-name header must match the tool in the body, or the call is refused.
- Application state crosses calls only through explicit IDs returned by tools.

Local stdio tools inside the computer (Playwright, document tools) are exempt until Codex supports 2026-07-28 over stdio; their network traffic still passes the gateway.

**Found in spike S0.1a:**

- **Codex speaks stateless 2026-07-28** when started with `features.mcp_2026_07_28 = true`. It calls `server/discover` first with `MCP-Protocol-Version: 2026-07-28`, then `tools/list` and `tools/call`. There is no `initialize`, no `Mcp-Session-Id` and no GET stream, and the method and tool-name headers are always present. Our MCP servers must return a full `DiscoverResult` (`resultType`, `supportedVersions`, `capabilities`, `serverInfo`, `ttlMs`, `cacheScope`).
- The flag is still marked "under development" in Codex 0.159, so its maturity is the remaining risk. We pin the Codex version and keep a test that fails if the flag's behaviour changes.
- Without the flag, Codex proposes 2025-06-18 and uses sessions. In either mode it accepts any version without checking, so OpenCrane's MCP servers and the gateway must **enforce** 2026-07-28 themselves.

## Responsibility split: gateway vs server

The gateway **enforces**; the OpenCrane decision service **decides** inside `ext_authz` and owns the truth. The gateway holds nothing it can't lose: no business state, no per-user secrets at rest, and no decisions beyond static rules generated from server configuration.

| Concern | agentgateway | Decision service (ext_authz) and server | Other |
| --- | --- | --- | --- |
| Computer tokens | Verifies signature, expiry and audience (JWKS) | Mints them at claim; holds the signing key | Secret store |
| Coarse allowlist (which models, MCP servers, web domains exist in this silo) | Enforces it (CEL rules, routes) | Generates the gateway config from admin settings | — |
| Fine decisions (this computer, this tool, these arguments; Allow/Ask/Deny; human ∩ agent) | Calls `ext_authz`, fails closed | Every allow/ask/deny decision, including budgets and approvals, is made in `ext_authz` | OpenFGA |
| Budgets | Reports usage after the reply | The budget actor charges reported usage once. Each paid send checks recorded spend against the applicable limits. Calls in flight may finish above the limit. | Budget stream and PostgreSQL projection |
| Approvals | Denies until approved | `ext_authz` denies with “approval required”; `tool.approval_requested` records the waiting action in the approval stream, and `decision.recorded` records the `ask` outcome; the person decides in the web app (`approval.decided`); on retry, `ext_authz` allows the call once, bound to requester, conversation, turn, assistant and argument digest | Event store (approval stream), with a Postgres projection |
| Company model keys (BYOK) | Uses them as backend credentials | Admin screen writes or rotates them | Kubernetes Secret or Secret Manager |
| Personal / connection credentials (OAuth, bearer) | Injects them into the upstream request | Connect, consent, refresh, revoke; hands the credential to the gateway per call | Secret store |
| Model routing, failover, MCP protocol, tool federation | ✅ | — | — |
| Web egress | Forward proxy with allowlist and logging | Allowlist policy | NetworkPolicy makes the gateway the only way out |
| Live view and takeover (human → computer) | — | Its own authenticated proxy | KasmVNC |
| Audit | Emits OpenTelemetry logs | The authoritative record: decisions, approvals, reservations, reconciled with gateway logs | — |
| Memory | Passes allowed scopes from `ext_authz` to the memory MCP | Resolves allowed scopes from IAM context; commands append `memory.*` events | OpenCrane memory MCP; Postgres memory projection |

Decisions happen in `ext_authz`; the server around it handles what happens before or after a request (UI, settlement, admin changes, schedules).

## Design rules for the main building blocks

### Computers

- **One computer per assistant** (owner decision 6). Conversations are threads on that computer. Group members always work as sub-agents of the group assistant, each in their own thread or sub-agent on its computer with their own personal memory plus the group memory. A team that wants separate desks creates more assistants.
- **Binding:**
  - Warm Pods are tenant-neutral until claimed.
  - At claim, OpenCrane binds a Pod to one computer identity, mounts its encrypted persistent volume at `/home/agent`, and issues short-lived computer and turn tokens.
  - A Pod never returns to the pool after a binding ends; it is destroyed.
  - Suspending stops the Pod but keeps the volume. Files, the Chromium profile and its logins, and Codex session files survive.
  - Resuming claims another warm Pod, mounts the volume, refreshes both tokens, and asks Codex to resume the thread from its session files. Open tabs, unsaved form text and running processes do not survive.
  - Pod Snapshots or gVisor checkpoint and restore may later provide faster resume behind the same interface; neither is required.
- **Portable Kubernetes:** a silo runs on any conformant cluster with a gVisor RuntimeClass and a CSI storage class with volume snapshots. Computers use the open-source `kubernetes-sigs/agent-sandbox` controller (`SandboxTemplate`, `SandboxWarmPool`, `SandboxClaim`), not a managed cloud variant.
- **No lasting secrets in a computer.** Codex, Playwright and KasmVNC run inside it. Company
  model calls and calls to reviewed MCP tools go through the gateway. The planned personal
  inference route goes through Models. Local shell and file tools run inside the computer.
  Route browser and other external computer traffic through the authenticated proxy.
- **Local forwarding proxy in every computer** (found in spike S0.1a):
  - Codex talks only to `127.0.0.1`. The proxy adds the computer and turn tokens as HTTP headers before forwarding to the gateway.
  - **Turn tokens are kept per thread, never one per computer.** Several conversations, and several requesters on a team assistant, run as threads in the same computer at once. The proxy looks the token up from the thread id that Codex sends on every call (session and thread headers on model calls, `_meta` on MCP calls). Sub-agents inherit their parent's turn. A token is dropped when its turn ends, and a call with no live turn is refused. (Round 2 showed one global token sending Alice's request upstream as Bob's.)
  - **Only Codex may use the proxy.** An approved shell command could read the proxy address and get the tokens stamped on its own calls. So the proxy must authenticate its caller (for example a Unix socket that only the Codex user can open). S0.1b proves this under gVisor. The gateway enforces policy for the traffic it handles.
  - Codex holds **no real provider key**: a key given to Codex is readable by the agent's own shell commands and can be written to its session files.
  - Codex's own approval prompts are not policy. Policy lives at the gateway; inside the computer, Codex runs its sandbox with on-request approval.
  - The bridge logs and dispatches Codex notifications strictly in arrival order, but never waits for a handler to finish (a handler waiting for a human approval would otherwise block every thread).
- **Delegated children** run as Codex sub-agents in the same computer. A task needing a different computer uses another assistant; a member's personal memory stays in their own thread on the group assistant's computer.

### Installing an MCP server

1. **Register.** The admin checks a Registry result, enters a URL or picks an image.
   Only explicit confirmation starts registration.
2. **Validate:** SSRF guard for remote servers. Signed, scanned images for hosted servers, deployed in `<silo>-mcp` with egress to their upstream only.
3. **Discover:** `server/discover` (2026-07-28 required) and the tool list, through a quarantine route. Store schema digests.
4. **Review.** Every tool starts blocked. Hints can suggest a mode. An admin reviews the exact
   tool definition, cost and effects before selecting Allow automatically or Ask.
5. **Publish:** generate the gateway route, CEL allowlist and `ext_authz` binding.
6. **Grant:** OpenFGA relations for people, teams and assistants.
7. **Connect** (if the server needs credentials): the person or admin completes OAuth or a bearer login in OpenCrane. Credentials go to the secret store, bound to user + profile.
8. **Watch:** tool-list or schema changes are held until re-reviewed.

Hosted MCP servers never run inside the gateway.

**Gateway hardening (found in spike S0.2):**

- The decision service is deny-by-default: only `server/discover`, `tools/list` and `tools/call` pass, and batches, case variants, duplicate keys, `resources/*` and unknown methods are refused.
- Bearer tokens (computer and turn) and arbitrary client headers are never forwarded upstream; only a small header allowlist passes.
- Credential headers are overwritten on every route.
- Approvals are bound to requester, conversation, turn, assistant and the argument digest.
- Model requests require a positive output-token limit and a single response. Spending uses reported input, cache and output counts after the call.
- The approval's argument digest is taken over a canonical JSON form (RFC 8785 style) that keeps number text exactly and refuses `__proto__`, `constructor` and duplicate keys. Lookups by tool name use maps, never plain objects. (Round 2 spent an approval with extra hidden arguments and gave `constructor` the Ask default.)
- Streamed model replies carry usage only in their last chunk. Settlement reads it from the stream (or agentgateway's native LLM fields), not from `json(response.body)`, which only works for replies that aren't streamed.
- agentgateway 1.5 drops leading zeros in fractional-second log timestamps; log ingestion must parse them carefully.

### Per-user MCP credentials (e.g. per-user Odoo)

- **Default:** one stateless MCP deployment. Per call, the decision service releases *this user's* lease for the selected profile, and the gateway injects it. The MCP server trusts only the injected credential and ignores identity in arguments.
- **Fallback, for servers that only take startup credentials:** one instance per user, scaled to zero when idle. Never inside the user's computer.
- **Team assistants** use the **requester's own profile by default**: the gateway injects the credential of whoever sent that turn, so Odoo applies that person's own rights and its audit shows the real person. A company connection (a bot user owned by an admin) is an opt-in, chosen per connection, mainly for routines with no person behind them. (Owner decision, 2026-10-01.)
- **Audit:** every credential release is recorded (user, profile, computer, tool, request).

### Memory

- **MVP store** (owner, 2026-10-01): `memory.*` events in NATS JetStream are the truth. Postgres projects memory facts per scope and searches them with full-text search; pgvector only if needed later.
- **Scopes:** person (preferences and personal facts), assistant notes (the assistant's own working notes), and group. Groups are flat; there are no organisation or department memory levels.
- **Group turns:** members always work as sub-agents of the group assistant. Each member's turn is their own thread or sub-agent in its computer, sees their personal memory plus the group's memory, writes preferences to personal memory and shared knowledge to the group. Any group member may write group memory, with no approval step.
- **Isolation:** turn tokens stay per thread; one member's personal memory never reaches another member's thread. Memory is never written to the shared computer's disk.
- **Access path:** Codex → local forwarding proxy → agentgateway (`ext_authz` passes allowed scopes from IAM context) → OpenCrane memory MCP (`remember`, `recall`, `correct`, `forget`). Effective rights on a turn = assistant grants ∩ requester rights; the MCP enforces those scopes on every read and write.
- **Turn start:** preferences and pinned facts from allowed scopes go into that thread's instructions with a size cap; fetch the rest with `recall`.
- **Dreaming:** a nightly per-scope job in the handler runtime uses a cheap model through the gateway with a budget. It merges duplicates, flags contradictions and expires stale facts, writing `memory.corrected` events with links to sources; it never crosses scopes. Replay rebuilds the projection without model calls.
- **External sources:** query mailboxes and CRM records live through MCP with the requester's own login by default.
- **No sharing between groups in the MVP;** sharing data across groups is a later design topic.
- **After the MVP:** Cognee may return as another projection, fed by replaying the same memory events plus document ingestion, without changing the agent's tools.

### Conversation stream and audit

- **Two channels, two trust levels.**
  1. The **event channel**: the server opens a WebSocket *into* each active computer's bridge (inbound only; NetworkPolicy allows ingress from the server alone). Over it, the server sends messages, approvals and Stop, and receives Codex events. These events are **reported by the computer**: useful, but not proof.
  2. The gateway observes company model, tool and web calls that pass through it.
     The planned personal inference route goes through Models.
- **What the bridge forwards** (from Codex app-server): turn start and end, streamed message text, reasoning *summaries* (raw chain-of-thought is not available from reasoning models and is not stored), tool-call and command start/end with exit status, file changes in the workspace, approval requests, and errors.
  - Events carry a per-computer sequence number, so a reconnect resumes without loss or duplicates.
- **Stored:** chat messages and activity items are plaintext fields in events and replayable PostgreSQL tables. Reasoning summaries follow the same retention rules. Screenshots are conversation files.
- **Audit record = server decisions + gateway observations + computer reports**, joined by shared ids: conversation, turn, step permit, reservation and approval. The gateway forwards the permit id upstream and logs it.
  - The audit view marks each line's source.
  - An effect in the gateway log without a matching permit or decision is an alert.
- **Web app realtime over WebSocket** (one connection per browser tab to opencrane-server). The browser never connects to the `EVENTS` stream.
  - **Subscribe:** the client sends `subscribe {conversation, since}`. The server checks OpenFGA, replays anything after `since` from the projection, then pushes live updates: chat text as it streams, activity, approvals, presence. Every message carries the conversation's position, so a reconnect resumes with no gaps.
  - **Revocation:** chat sockets check direct-chat participants when they subscribe.
    They do not watch later participant changes yet. Member removals close the
    member's socket within two seconds. When #216 merges, it adds live participant updates for
    chat, desktop viewing and file access.
  - **Commands stay on the HTTP API** (the API of record for every client: idempotency keys; an OpenAPI description is not written yet). The socket may carry lightweight actions (typing, presence, "mark read") as typed messages with request ids and acknowledgements.
  - **Protocol:** versioned, typed JSON messages (zod schemas shared with the web app) over the plain `ws` library.
  - **Security:** the session cookie is checked on upgrade, with a strict `Origin` check (defence against cross-site WebSocket hijacking), heartbeats, per-connection rate limits, and backpressure (drop live deltas, never drop state updates).
  - **Scaling across server replicas:** each replica receives the per-conversation updates it needs through internal NATS core subjects (not the `EVENTS` stream), so any replica can serve any socket. Ingress: WebSocket-enabled routes with long idle timeouts.
  - The live view and takeover already use WebSocket (KasmVNC), so the web app has one realtime technology.
- **Later option:** browsers connect to NATS over WebSocket directly, on a separate browser-facing account with redacted per-conversation UI subjects and short-lived tokens from an auth callout. Consider it only if the server's WebSocket layer becomes a bottleneck.

### Live view and takeover

- **The stream never leaves the Pod directly.** The KasmVNC stream reaches people only through the OpenCrane server's authenticated proxy.
- **Permissions:** viewing is for conversation participants; control is for the current requester only. Delegated control is not supported.
- **Takeover pauses the agent** and is audited as a human action. Browser sessions made during a takeover stay in the computer's profile on its encrypted volume, so the volume is sensitive data.

## Event-driven core

**The event store is the only source of truth; PostgreSQL holds content that can be replayed from it.** Every state change is an event, and every piece of logic is a projection (event → content) or a reaction (event → action → new events). **Which event triggers which logic is defined in [docs/architecture/events.md](docs/architecture/events.md)**; CI keeps code and catalogue in step.

- **Events are facts, named in the past tense:** `message.posted`, `approval.decided`, `effect.observed`, `member.removed`, `routine.due`, `memory.written`, `mcp.tools_changed`. Each has a typed schema in TypeScript and a CloudEvents-style envelope (id, type, source, time, subject, silo, principal, correlation ids: conversation, turn, permit, reservation, approval). The [event catalogue](docs/architecture/events.md) is checked by `npm run check:events`.
- **Commands write one event, nothing else ("listen to yourself").** A command validates, then does **one atomic append** to the event log. State tables (conversations, budgets, approvals, memberships) are **projections** kept up to date by listeners. There are no multi-table business transactions and no "write state, then publish".
- **The only synchronous atomic step is a conditional append,** where a rule needs one consistent answer: an expected stream version, or a unique key, on the budget stream (admission and settlement), the approval (use once) and state-guarded commands (only a *pending* approval can be decided). One stream per rule serialises concurrent writers without locks across tables. Budgets use a **single-writer budget actor per silo**: one leader-elected process in the decision service handles admissions and settlements **in order**, in memory, and appends each result. The expected stream version stays only as a fence, so a stale leader after failover can't write. There are no locks and, in normal operation, no conflicts. The budget stream holds every ceiling (global, paying group, optional assistant), so a single conditional append checks all of them and records the one charge; that is ample at silo scale. OpenFGA is a **projection** too: its tuples are rebuilt from membership and grant events, never edited directly.
- The UI may lag its own writes by milliseconds. Access removal has an overall two-minute
  limit for the MVP, including OpenFGA and credential release. See owner decision 14 for
  the tighter checks.
- **Delivery:** JetStream **ordered consumers** feed projections (consumer sequence and row in one Postgres transaction) and a per-silo dispatcher. The dispatcher hands each event to the job queue (see decision 7), which fans it out to subscriber queues, **in order per stream** (per conversation, per budget), using pg-boss `key_strict_fifo` queues keyed by stream id. There is one writer per stream at a time, so **projections need no locks**, and different streams run in parallel. A failing event holds back only its own stream (strict FIFO) and raises an alert; it is never skipped. Delivery is at-least-once: handlers are idempotent (keyed by event id), retried with backoff, and failed events land in a monitored dead-letter queue that can be replayed. `LISTEN/NOTIFY` wakes the browser streams.
- **Three event sources, one log:**
  1. server commands (decisions, approvals, admin changes);
  2. computer reports (Codex events through the bridge);
  3. gateway observations (external calls from its logs).

  The audit view is a read over this log.
- **Examples of reactions:**

| Event | Reaction |
| --- | --- |
| `approval.decided` | Wake the computer and deliver the decision |
| `effect.observed` | Charge reported usage once |
| `member.removed` | Remove OpenFGA relations, stop credential release, suspend their computers |
| `routine.due` | Post the routine's message to its assistant |
| `memory.written` | Mark that scope for nightly dreaming |
| `mcp.tools_changed` | Quarantine the MCP server until re-reviewed |

- **Rules:**
  - Ordering holds **within** a stream, never **across** streams (for example `member.removed` against a conversation's `message.posted`). Handlers therefore always recheck current state.
  - An **event never grants anything.** Each handler rechecks current permissions before acting.
  - Events are append-only. "Forget" purges payloads, or deletes the per-conversation key, and leaves a tombstone.
  - Handlers never call each other directly; they emit new events.
  - **Only OpenCrane's command handlers may publish to `ev.>`.** NATS runs with TLS and accounts; computers, the gateway and the browser never get publish rights (S0.7 ran without auth, so Phase 1 adds and tests this).
- **Later, without changing the core:** a JetStream consumer (or NATS-to-Kafka bridge) exports the event log for SIEM, analytics across silos or external integrations. JetStream stays the source of truth.

## Runtime and operations

- **No serverless platform in the MVP.** Projections and reactions are small TypeScript handlers in one `workers` Deployment per silo, fed by the dispatcher and pg-boss. Per-stream order, retries and dead-letter already come from pg-boss; a function platform would add cold starts and a second networking layer, and it would make per-stream ordering harder, not easier.
- **KEDA** (event-driven autoscaling) where scaling to zero pays off:
  - per-user hosted MCP instances (the fallback pattern);
  - the `workers` Deployment, scaled on queue depth (KEDA's PostgreSQL scaler).

  Computers are scaled by Agent Sandbox itself.
- **Logs and traces per handler:** every projection and reaction is a named handler with its own pg-boss queue (e.g. `settle-budget`, `wake-computer`, `update-openfga`).
  - Each run logs structured JSON with `handler`, `event_id`, `event_type`, `stream`, `attempt` and `trace_id`, and is one OpenTelemetry span.
  - A trace follows command → event → reactions → follow-up events.
  - Filter logs by `handler` in the chosen log store, such as Loki; each handler gets a dashboard (runs, failures, latency, dead-letter).
  - pg-boss keeps each job's state, attempts and last error in Postgres.
  - An admin "event timeline" view shows, for any event, which handlers ran, their status and a link to their logs.
  - Noisy or risky handlers can run as their own Deployment (label `handler=`) without changing code.
- **Watching the system:** OpenTelemetry from every component, to any compatible backend such as a Grafana stack (Prometheus, Loki, Tempo). Required metrics and alerts:
  - **projection lag:** checkpoint behind the `$all` head;
  - **dispatcher lag;**
  - **dead-letter size**, and **streams held** by a failing event;
  - **Revocation latency.** Measure from the saved `member.removed` event to the OpenFGA
    update and to the affected requests and sessions losing access. The overall MVP limit
    is two minutes (owner decision 14).
  - **budget-actor latency;**
  - **gateway decision latency and fail-closed count;**
  - **effects without a permit**, which should always be zero.
- **Later:** Knative becomes worth considering only when assistants build and publish their own small apps (the "micro-app" idea). Those apps benefit from scale-to-zero serving; the core does not.

## Data stores

**One PostgreSQL per silo** (a CNPG cluster with several databases, point-in-time backups to S3-compatible object storage) holds almost everything. Other stores are added only where Postgres genuinely can't do the job.

| Store | Holds | Why |
| --- | --- | --- |
| **Event store (NATS JetStream, decision 2)** | Every event, one subject per entity (see the [catalogue](docs/architecture/events.md)). The only source of truth; R3 replicated, unlimited retention, backed up | Apache-2.0; per-subject conditional appends; ordered consumers; doubles as a bus |
| **PostgreSQL (CNPG), database `opencrane`** | **Content projections**, all replayable: members, teams, assistants and owners, computers, conversations, messages, activity, approvals, installed MCP servers and tool modes, connections (secret references only), grants, budgets, usage, routines, audit view, memory facts per scope (full-text search), plus projection checkpoints | Queryable content; drop and rebuild by replay; one engine, transactions, point-in-time restore, well known; business rules in TypeScript |
| same cluster, database `jobs` | pg-boss queues: ordered per-stream delivery to reactions, retries, dead-letter, cron (routines, monthly budget period, dreaming, housekeeping) | pg-boss runs on Postgres; no extra queue service |
| same cluster, database `openfga` | OpenFGA relationships (humans, agents, scopes) | OpenFGA's Postgres backend; one backup with the rest |
| **S3-compatible object storage** | Uploads and generated files, database backups | Not a database; per-silo buckets, encrypted; GCS, DigitalOcean Spaces or MinIO for local tests |
| **Secret store** (Kubernetes Secrets or an external secret store) | Company model keys, per-user credentials, the token-signing key | Secrets never go in Postgres |

**Not in the first version:**

- **SurrealDB:** ruled out by the OSI-only licence rule (BSL).
- **Redis:** only if the gateway runs several replicas and needs shared rate-limit counters. Budgets don't need it; they live in Postgres behind `ext_authz`.

**Zitadel** keeps its own database, run by the platform or as Zitadel Cloud. It is shared across silos with one organisation per customer, as in OpenCrane 1.

## IAM context in every gateway decision

`ext_authz` must **always** have the full IAM context of a call. It never decides on the computer's identity alone.

**Two tokens on every call:**

- The **computer token** (from claim and bind) says *which computer and assistant* is calling.
- The **turn token** says *on whose behalf*. The server issues it when it delivers a message, approval or routine firing to the computer; the bridge attaches it to every call Codex makes for that turn. It carries silo, conversation, turn, requester, assistant, and the delegation chain (root requester → parent turn). A routine firing carries the routine owner; a team assistant's call carries the person who asked.

Both are short-lived and signed by OpenCrane. The gateway verifies them and forwards their claims to `ext_authz`.

**What `ext_authz` assembles for each call:**

| Part | Source |
| --- | --- |
| Who | Requester, assistant, computer and delegation chain (from the tokens) |
| Live status | Membership and role, team memberships, whether the assistant and computer are active (projections) |
| Permission | OpenFGA: requester ∩ assistant may use this tool, model, scope or destination |
| Allowed memory scopes | IAM context: assistant grants ∩ requester rights for person, assistant notes and group scopes; passed through the gateway to the memory MCP, bound to this thread's turn |
| Tool rules | Allow / Ask / Block mode, and the approval state for these exact arguments |
| Credential | The connection and profile bound to the requester (or the company connection) |
| Money | Budget actor checks settled charges against each applicable limit |

**Always available:**

- The decision service, OpenFGA (backed by CNPG with a standby) and the budget actor run with at least 2 replicas each in the silo, with disruption budgets and high priority.
- If any part of the context can't be read, the decision is **deny** (fail closed), and the assistant pauses with a clear reason.

**Always current:**

- Permissions are never granted from a stale cache. OpenFGA is queried per decision, with higher consistency after a recent revocation.
- Monitor IAM projection lag. The overall MVP limit for revocation is two minutes
  (owner decision 14).
- Only immutable facts (tool schemas, price table) are cached.

**Always recorded:** each decision appends an event with the decision, the requester and assistant, and a digest of the IAM context used. Audit can then show exactly which rights allowed or refused a call.

## Phase 0: spikes (decide before building)

Each spike is one night of agent work plus a morning decision. The result is a one-page ADR in `docs/adr/`.

**Start gate:** the prototype and MVP work starts once **S0.1 (Codex in a computer), S0.2 (gateway + IAM context) and S0.7 (NATS JetStream event store)** pass. The other spikes run alongside, just ahead of the phase that needs them:

| Spike | Must pass before |
| --- | --- |
| S0.8 (handler runtime) | the reactions part of Phase 1's event core; pg-boss is the default if it hasn't reported yet |
| S0.3 (warm pool + suspend by disk) | Phase 2 |
| S0.5 (live view / takeover) | Phase 3 |

| # | Spike | Pass condition | Decides |
| --- | --- | --- | --- |
| S0.1 | **Codex app-server in an Agent Sandbox Pod under gVisor** | Streams a reply through agentgateway to a model; pauses for an approval and resumes; a sub-agent runs; after a Pod kill we can tell whether the call was sent | Harness choice (fallback: OpenCode, then Goose) |
| S0.2 | **agentgateway decision hook** | Every call reaches `ext_authz` with verified computer and turn token claims, and the decision uses live OpenFGA, membership and budget context (a revoked member is denied within 2 seconds; missing context → deny); speaks MCP 2026-07-28 end to end; rejects other versions and header/body tool mismatches; `ext_authz` fails closed when OpenCrane is down; oversized bodies are rejected; client headers are stripped; an injected credential reaches the MCP server and is not logged; the deny-until-approved flow works | Gateway choice (fallback: the Envoy stack) |
| S0.3 | **Warm pool + suspend by disk** | On k3d and GKE, a warm Pod is bound to a computer identity at claim; suspend keeps its volume; resume claims a warm Pod and mounts it; files, browser logins and the Codex thread survive; computer and turn tokens are refreshed; claim and resume latency are measured | Computer lifecycle |
| S0.5 | **Live view and takeover** | KasmVNC through the OpenCrane gateway: view-only for participants, control for the requester only; the agent pauses while a human is in control | Streaming component |
| S0.7 | **Event store: NATS JetStream (fallback: Postgres event store)** | Conditional append per entity subject (expected last-subject sequence); ordered replay into a projection with the consumer sequence checkpointed in the same Postgres transaction; dispatcher into pg-boss; replay rebuilds a projection; R3 failover without lost or reordered events; many-subject scale (at least 1M entity subjects); backup and restore of the stream | Event store (decision 2) |
| S0.8 | **Handler runtime: pg-boss vs Restate vs Hatchet vs Temporal** | Per-key ordered handlers (one writer per stream); retries and dead-letter; **logs and history per handler in a UI**; the budget actor as a keyed single writer; licence review; ops cost per silo | Handler runtime (decision 7) |

**After the MVP:**

- **S0.4 — optional Cognee projection:** reuse OpenCrane 1's isolation contract suite; qualify replay plus document ingestion, deletion after consolidation, deployed model and embedding settings, scope isolation through the memory MCP, latency and graph backend. This is not an MVP start gate.

## Phases and acceptance

| Phase | Scope | Done when | PRs (1 October estimate, no longer valid) |
| --- | --- | --- | --- |
| **1. Foundation** | Repository, CI and event core; local dev stack (#10); Zitadel sign-in (#11); typed catalogue, conditional append, checkpointed projections, dispatcher, replay, OpenFGA and WebSocket realtime | **Passes on a fresh dev stack:** sign in/out; `member.joined` reaches members, OpenFGA and a live subscriber; members and MCP catalogue replay verify; admin integrations return typed rows | 2–4 |
| **2. Prototype: talk to your computer** | Computer image (Codex, runtimes, Playwright, MarkItDown); bridge; warm-pool claim/bind; chat UI; upload; models through agentgateway with a simple cap | **Passes on a fresh dev stack:** a person chats with their assistant, it reads an uploaded PDF, and the answer survives reload and Pod replacement | 10–14 |
| **3. Governed work** | EUR price table, reported usage and spending limits; Allow/Ask/Block and approvals; MCP install; per-user connections and credentials; Odoo through a separately managed MCP server; screenshots; live view/takeover; audit | **Passes on a fresh dev stack:** Odoo read and approved write, every refusal case, budget exhaustion and audited takeover | 16–22 |
| **4. Company product** | Flat groups, shared assistants and child chats; administration screens; Postgres memory MCP (remember/recall/correct/forget, full-text search, capped preferences, pinned facts, nightly dreaming); routines; delegation under one root budget | **Passes on a fresh dev stack:** MVP stories; group memory without approval; isolated personal and group memory; no memory on disk; correction, forgetting, replay and dreaming; cross-user, unauthorised-scope and cross-silo denials | 20–28 |
| **5. Qualification and hardening (#15)** | Helm umbrella; CNPG and backups; NATS R3 and failover; coordinated NATS/Postgres/volume backup and restore drill; fresh managed-cluster installs; memory replay; gateway/live-view security; negative tests; operator docs; cross-replica realtime | Full journey list passes on a fresh managed-cluster install; restore drill passes; no open Critical/High finding | 14–20 |

Phases 1–4 use the local Compose services and host processes, with computers in
Agent Sandbox Pods under gVisor on `ocn`. Helm packaging is Phase 5, following
[the owner's 1 October decision](https://github.com/elewa-git/opencrane-new/issues/7).
A dev-stack PASS does not claim OIDC, R3, failover or disaster-recovery qualification.

The [Phase 5 qualification spec](docs/specs/phase-5/spec.md) and its
[PR rows](docs/specs/phase-5/tickets.md) separate local and hosted proof. The
[16 October default](https://github.com/elewa-git/opencrane-new/issues/15#issuecomment-6209646545)
lets local k3d packaging and drills start alongside Phase 4. Hosting waited for
the owner until the [pilot track](#pilot-track) brought a first hosted installation
forward. On 19 November the owner took that installation off the pilot's critical
path (#1109). The owner still approves its cloud spend before any resource is created. P3-22 and P4-28 retain their product journeys and live completion
gates; Phase 5 reruns them on fresh packaged installs.

## Estimate

The 1 October forecast (about five whole features a night, 38-49 PRs in all) did not hold: by 10 November 821 PRs had merged and Phases 3 and 4 had not passed live. There is no new forecast yet. After the first hosted installation on the [pilot track](#pilot-track), the owner sets one, counted in slices per ticket, not in PRs.

## Copy from OpenCrane 1 (source commit `10abd0ef6`)

This work succeeds OpenCrane 1, from the local folder `opencrane-2` at commit
`10abd0ef6`. The first estimate was a prototype in about 4–5 weeks and the MVP
in about 12–16 weeks of nightly work. Use the [current estimate](#estimate) for planning.

Record the source commit in each copied file's header or README.

| Area | Copy | Change on copy |
| --- | --- | --- |
| Product | Contract, user stories, 27 September decisions (done), admin design targets (`docs/design/administration-lifecycle/`, `tests/design-targets/`) | None |
| Infrastructure | Prerequisite scripts (ingress, cert-manager, CNPG pins, CNI check, storage classes, DNS), `configure-oidc.sh`, the `apps/postgres` chart, the Agent Sandbox hardening chart, the ClamAV scanner, suspend/teardown/verify scripts | Target conformant Kubernetes; require gVisor and CSI volume snapshots; use the open-source Agent Sandbox controller; keep volumes on suspend; Postgres backups on; add the logout redirect in OIDC config |
| Libraries | `libs/backend/observability`; `infra/auth` (OIDC + encrypted sessions); `infra/workload-identity`; `infra/agent-sandbox` (claim adapter); `infra/mcp-remote-client` (SSRF guard); the MCP credential secret store; `infra/http`; members and invitations; BYOK and model registration | Logout uses a native form POST and a 303 provider redirect; step-up checks `auth_time`; grants become OpenFGA relations |
| Authorisation vocabulary | `libs/models/authorization` catalogue | Rewritten as the OpenFGA model |
| Frontend | Theme, UI elements, conversation components, **approval card**, A2UI rendering, onboarding, members; Storybook | About 5 libraries in total; Linux-only screenshots for about 30 key states |
| Process | A short AGENTS.md, the `review`, `review-verifier` and `deploy` agents, the dependency-boundary lint, the deploy-ledger practice | ESLint instead of custom style scripts |

**After the MVP, if Cognee returns:**

- the Cognee chart and patches, plus its key creator, after S0.4 qualification.

**Do not copy:**

- the KurrentDB turn protocol, activation queue, completion records and sagas;
- the SQL business-rule triggers and baseline tooling;
- per-attempt model keys and the pre-forward retry;
- the server-side model loop and turn compiler;
- McpTask, the run-tree ledger, skill-authoring, knowledge/retrieval, ResourceShare, usage snapshots;
- the separate artifact service and preprocessor;
- the heavyweight review gates.

## Open decisions (owner)

1. **Memory store: OpenCrane memory on Postgres for the MVP; Cognee deferred** (owner, 2026-10-01). `memory.*` events remain the truth; only person, assistant notes and flat group scopes, with no sharing between groups.
2. **Event store: NATS JetStream (decided direction; confirm in S0.7).** KurrentDB is ruled out: its KLv1 licence is not acceptable for customer silos. JetStream is Apache-2.0 (CNCF) and provides:
   - one subject per entity stream (e.g. `ev.conversation.<id>`);
   - **conditional appends** with `Nats-Expected-Last-Subject-Sequence`;
   - ordered consumers for projections;
   - durable consumers for the dispatcher;
   - R3 replication for high availability;
   - unlimited retention for the source of truth.

   It also serves as the message bus if one is needed later. Fallback if S0.7 fails: a PostgreSQL event store (Message DB, or Emmett once its licence is confirmed).
3. Cross-silo warm pools: per-silo pools for the MVP. Shared neutral pools only after a separate security ADR.
4. OpenFGA or SpiceDB. OpenFGA is the default for its Postgres backend; revisit if revocation latency fails a test.
5. The test silo and domain for weekly fresh installs, and the €5 live-provider envelope with a provider-side hard limit.
6. **Computer per assistant, not per conversation** (decided by the owner, 2026-10-01). A person's assistant keeps one computer across its conversations, with the same logins, workspace and browser profile, like one laptop per colleague. A team assistant has one computer with team scope, which its members share like a shared desk; a team that wants separate desks creates more assistants, each with its own computer. Members run as their own threads/sub-agents in that computer, with personal memory isolated per thread alongside group memory. Delegated children share the computer; a task needing a separate computer uses another assistant.
7. **Handler runtime: pg-boss (recommended), unless S0.8 favours Restate, Hatchet or Temporal.** Temporal (MIT) is the most complete: entity workflows as single writers per key, Updates for synchronous answers, native schedules and timers, and a per-run history UI. Its costs are a cluster per silo (or shared namespaces), determinism and versioning rules on workflow code, and keeping its workflow history from becoming a second source of truth; it would run processes, while facts stay in the event store. Restate's Virtual Objects give one writer per key, durable handlers and a UI per invocation; Hatchet (MIT, on Postgres) gives key-based concurrency queues with monitoring and logs per run. Either could replace pg-boss plus our own dispatcher and handler dashboards. Absurd is no longer needed. The computer design removes turn orchestration, so what remains is cron, retries, event fan-out and **ordered per-stream processing**. pg-boss does all of that natively on Postgres, the last through `key_strict_fifo` queues; Absurd adds durable multi-step workflows the design no longer needs.

8. **Money is integer EUR cents everywhere** (owner, 2026-10-01): every amount in events, projections and APIs is an integer number of euro cents (`…Cents`), never a float in euros.
9. **Tool-change events** (owner, 2026-10-01; names proposed). There are two kinds of tools, so two events:
   - `mcp.tools_changed`: a registered MCP server's tool list or schemas changed. The server is quarantined until re-reviewed.
   - `toolset.changed`: the computer's own tools changed, through a new computer image (CLI programs, runtimes, local stdio MCP such as Playwright) or Codex built-in tool settings (shell, `apply_patch`, `web_search`, `view_image`, `spawn_agent`). Admins review it, and computers pick it up at their next claim or resume.

   CLI programs are governed by what the image contains and by the gateway, which sees every network call they make; hosted built-ins such as `web_search` are allowed or stripped by the gateway on the model request.
10. **Sign-in is pinned to the silo's organisation in production** (owner, 2026-10-01): `OIDC_EXPECTED_ORG_ID` is required when `NODE_ENV=production`, so no other organisation on a shared Zitadel can sign in to a silo.
11. **Dev-only build data packages** (owner, 2026-10-01): transitive build-time data packages under CC-BY or CC0 (caniuse-lite, spdx data, mdn-data, from the Angular toolchain) are accepted. They never ship in a silo's runtime images, which stay OSI-only.
12. **Kubernetes-native computers** (owner, 2026-10-01): no cloud-specific feature or Pod Snapshot is required; suspend keeps the encrypted volume and resume mounts it in a warm Agent Sandbox Pod.

13. **First-member bootstrap** (owner, 2026-10-02): installation prints a single-use token expiring after 24 hours; the first authenticated user in the configured Zitadel organisation to claim it becomes owner through one event. This is for a fresh silo: any membership history disables this path, with expected sequence zero across member streams checked in the same append. Ownership transfer is #24. The dev stack keeps its explicit owner bootstrap.

14. **Access removal has an overall two-minute limit for the MVP** (owner, 15 December 2026).
    Count from the saved removal or revocation. The limit covers member removal, grant revocation,
    taking an assistant off someone's key and closing an affected viewer. Keep the two-second
    write and turn validations and the tighter tested limits for gateway, socket and viewer
    access. Busy checks can refuse valid work, and activity that leaves access unchanged
    should never cause a refusal. After the pilot, #1100 will design how to check only the events
    that affect the decision and refuse when current access cannot be proved. The design is still
    open. #1101 implements it after review.

15. **The pilot runs on the tailnet** (owner, 2026-11-19). The demo is the pilot; people reach it by its Tailscale name only. The hosted-cluster night (#1109) and a public address (#1163) do not block it. See the [pilot track](#pilot-track).
16. **Security effort goes to the edge of a silo** (owner, 2026-11-29). Most security risks are managed at the periphery, not inside the cluster. See the [simplification track](#simplification-track).
17. **Memory does not wait for Forget** (owner, 2026-11-29). Memory in turns (#97) is not held back by a decision on what Forget promises.

**Waiting for the owner, checked on 1 December 2026:**

- whether the pilot moves to an EU server (#1167);
- the status of each decision record (#1039).

The other ideas awaiting a decision are in the simplification track's **Proposal for the owner** list.

## Risks

- **Too much caution inside the silo:** six weeks of work hardened features that nobody could use yet. Follow open decision 16. The two memory bullets below, and Phase 4's "no memory on disk", predate that decision and are reviewed together with the turn memory spec.
- **Licences:** only OSI-approved open-source components run in customer silos. KurrentDB (KLv1) is ruled out. SurrealDB and Redpanda (BSL), EventSourcingDB (closed source) and Axon Server (commercial) fall under the same rule, and Restate's server licence must be checked in S0.8.
- **Young components:** agentgateway had a high-severity MCP authorisation advisory in 2026, and Agent Substrate isn't ready. Pin versions, track advisories, and keep policy decisions in OpenCrane so the gateway can be swapped.
- **Harness dependency:** keep the computer bridge thin, so Codex can be swapped for OpenCode or Goose.
- **Memory isolation:** enforce allowed scopes on every MCP call and test simultaneous member threads; no personal memory may leak through assistant notes, shared instructions or disk. Memory never grants anything.
- **Dreaming:** budget the nightly job, keep it within one scope, record changes as `memory.corrected`, and test correction, forgetting and replay.
- **Recall quality:** qualify Postgres full-text search on real tasks before adding vector search or a later projection.
- **Persistent volumes hold sensitive state:** use per-silo encrypted storage and short-lived tokens only; keep memory off the shared computer's disk and prevent a volume from being mounted by another computer identity.
- **Scope creep:** at most six feature tickets are in progress at once, the pilot track comes first, and each ticket has limits ([delivery rules](docs/process/standards.md#delivery-rules-finish-before-you-start)). This replaces the earlier rule that a phase starts only after the previous phase passes live, which was not being followed.

## Model selection decision — 2 October 2026

Owner: “allow all models but keep optimising. Choosing the right tool for the job
is more important than cost.” The eleven-model registry and prices live in
`libs/models/main/src/state.ts`; nano and mini are excluded. Chat turns default to
6.1 Sol; the explicit task table routes demanding work to Astra and scoped work
and frequent automations to Luna. Owners/admins see prices and routing through
`/api/org/models`. Existing integer-cent daily/monthly caps apply to every model.
See [the models contract](libs/models/README.md) and
[qualification evidence](docs/process/models-evidence.md).
