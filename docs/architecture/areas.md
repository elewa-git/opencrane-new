# Domains and subdomains

Use the OpenCrane structure v2 map to decide where a rule belongs. Start with the
question a caller asks, find the subdomain and look for an existing answer there.
Follow the [backend file map](backend-moves.csv) from a current file to the proposed
destination. The [repository plan](../../ARCHITECTURE.md) explains the migration order.

The map has **nine business domains and five platform domains**, with 36 subdomains.
The [ownership data](area-map.json) assigns each of the 180 events in the
[starting catalogue](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/docs/architecture/events.md#catalogue)
to one parent domain. Business domains own 176 events and platform domains own four.
A domain can supply a decision without owning any events.

The names and questions below come from the v2 map. The paths show how we propose
to implement it. Each example links to the original revision. An example can contain
several responsibilities. Its current location does not determine its owner.
See the [current workspace graph](workspaces.md) for packages that exist today.
[Memory](../../libs/memory/README.md) separates the facts read by Server from
the checks and commands that change them.
[Recorded facts](../../libs/memory/recorded-facts/README.md) checks the
revisions used by a turn without depending on its caller.
Within Memory changes, [cleanup](../../libs/memory/cleanup/README.md) records
whether the old key and search results have gone.
[Maintenance](../../libs/memory/maintenance/README.md) records the member’s
choice of assistant and payer, then the result of preparing a nightly allowance.
The ownership check recognises the three files that record these events.
[Routines](../../libs/routines/README.md) checks saved runs without starting a scheduler.

## Event ownership

One domain owns the rule for issuing each event. Another domain may call the
operation. The app supplies it when a direct import would point up the
[package order](dependencies.md#allowed-library-imports). Record appends the
event. Dispatch and replay do not transfer ownership.

Compare writers with [the ownership data](area-map.json). Track exceptions
by event and operation, including builders passed to an append helper. Remove
each exception when the owner takes over. Keep custody in Secrets. Tools
coordinates release because it selects the account. Isolation enforces network
boundaries. Models admits calls and Tools publishes gateway configuration.
Tools supplies saved records to [company approval](../../libs/routines/company-approval/README.md).
The routine checks neither read a credential nor send a request.

The [existing Ops schedule checks](../../apps/ops/src/routines/occurrences/README.md)
own the due, missed and skipped events while scheduling remains parked.
The map names those three files individually. Moving them within Ops gives
no other worker permission to record an occurrence.

## How to apply the map

- Identify the owner of the decision before choosing a folder. For example, Agents
  owns onboarding even though Server accepts the request and a worker confirms the answer.
- Use the same reasoning for event names. Agents owns `assistant.*` and `onboarding.*`.
  Conversations owns the `agent.*` turn activity. Tools and accounts owns
  `permission.tool_mode_set`. Preserve the event names when moving code.
- Use a map at the domain root and separate packages below it. The main library lives
  in `main/`. A nested operation such as `personal/onboarding/` has its own package
  alongside it. See the [library rules](../process/standards.md#library-packages).
- Keep transport, process lifetime and coordination in the apps. Protocol describes
  browser contracts. Configuration and observability support all the domains.
- A dependency means the caller needs an answer. Check the [dependency graphs](dependencies.md)
  before deciding whether to call a public operation or pass the answer into it.

## Business domains

### People and access

Invite or remove a member, update a role, grant or revoke access. Keep recorded membership distinct from effective access.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Membership | Which role has been recorded for this member? | `libs/people/main/src/membership/` | [`currentMembership`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/ownership.ts#L197) |
| Effective access | May this member act now? | `libs/people/access/src/` | [`readActiveMember`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/member-authority.ts#L38) |
| Grants | Which resource grants still apply? | `libs/people/main/src/grants/` and [the saved grant reader](../../libs/authz/grants/src/decision-grants.ts) | [`readDecisionGrants`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/decision-grants.ts#L98) |

### Conversations

Manage participants, messages and turn order. Own the capabilities of a session. Ask People about membership and Models about the payer.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Participation | Who may read or post here, and what choices belong to this join? | `libs/conversations/main/src/participation/`, [preferences](../../libs/conversations/preferences/README.md) and [membership records](../../libs/events/conversations/membership/README.md) | [`chatAccess`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/chat/access.ts#L45) |
| Session capabilities | What can this kind of conversation do? | `libs/conversations/main/src/sessions/` | [`sessionConfiguration`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/events/src/session-configuration.ts#L31) |
| Turns | Can this turn start and what happened during it? | `libs/conversations/main/src/turns/`, [turn endings](../../libs/conversations/turns/README.md) and [Computer records](../../libs/events/computers/turns/README.md) | [`turnCommand`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/chat/turns.ts#L84) |

### Agents

Own the identity, settings and onboarding of personal and shared agents. Make those facts available to other domains.
[Personal verification](../../libs/agents/personal/verification/README.md) runs inside Agent Gateway.
It asks the reviewed identity tool for the connected account after Gateway authorises the check.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Personal Agent | Which agent belongs to this member? | `libs/agents/personal/` and [personal onboarding records](../../libs/events/agents/onboarding/README.md) | [`personalAssistantId`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/personal-assistant-id.ts#L3) |
| Shared Agent | Which group owns the agent and who may use it? | `libs/agents/shared/src/` | [`createSharedAssistant`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/assistants/commands.ts#L38) |
| Catalogue agent | Which pages must Gateway read for a complete tool list? | `libs/agents/catalogue/src/` | [`discoverInventory`](../../libs/agents/catalogue/src/discover.ts) |
| Provider verification agent | Which model request may an administrator authorise for a test? | `libs/agents/verification/src/` | [`testBody`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/provider-verification.ts#L56) |

### Computers

Start, resume or stop a computer. Set the allowed destinations. Ask Isolation to enforce them.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Lifecycle | May the computer start, resume or stop? | `libs/computers/lifecycle/src/` | [`resumeComputer`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/ops/src/lifecycle.ts#L247) |
| Viewing and control | Who can watch or take control? | [Viewing](../../libs/computers/viewing/README.md), [control requests](../../libs/computers/control/main/README.md), [leases](../../libs/computers/control/leases/README.md), [pause records](../../libs/computers/control/pausing/src/bridge-pausing.ts) | [`readComputerControl`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/auth/src/computer-summary.ts#L33) |
| Remote Framebuffer | Which desktop bytes may pass through an authorised connection? | `libs/computers/rfb/src/` | [`viewerStream`](../../libs/computers/rfb/src/rfb.ts) |
| Network destinations | Which destinations did the user allow? | `libs/computers/destinations/src/`, `libs/computers/website-permissions/src/` | [`readEgressDomains`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/egress-domains.ts#L4) |

### Tools and accounts

For an approved tool call, [credential release checks](../../libs/tools/credentials/release/README.md)
compare the saved decision, account and profile. The credential broker checks
access again before it sends a key.

[Local delivery](../../libs/tools/local/README.md) sends approved calls to
installed tools. [Remote delivery](../../libs/tools/remote/README.md) uses
the reviewed HTTPS address and handles any released personal key.

Review tools, select an account, ask for consent and consume an approval once. Delegate secret material to Secrets.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Tool catalogue | Which reviewed tools can people discover? | `libs/tools/catalogue/src/`, [page approval](../../libs/tools/catalogue-approval/README.md), [hosted admission](../../libs/tools/hosted/admission/README.md), [review and publication](../../libs/tools/review/README.md), [add-on commands](../../libs/tools/addons/src/addon-requests.ts), [request records](../../libs/events/tools/requests/README.md), [instance commands](../../libs/tools/instances/main/README.md), [results](../../libs/tools/instances/results/README.md), [server runs](../../libs/events/tools/instances/README.md), [scan records](../../libs/events/tools/images/README.md), the [startup credential review](../../libs/tools/credentials/startup/src/hosted-registration-review.ts) and the [installation worker](../../apps/agent-gateway/src/discovery/install-worker.ts) | [`readToolPolicy`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/tool-policy.ts#L31) |
| Account selection | Whose account will the tool use? | [Accounts](../../libs/tools/accounts/README.md), [selection](../../libs/tools/credentials/selection/README.md) and [profile history](../../libs/tools/credentials/history/README.md) | [`requirePersonalConnectionAccess`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/connection-selection.ts#L480) |
| Approval | Who may approve this particular call? | `libs/tools/approvals/src/` and [saved requests](../../libs/events/tools/approval-requests/README.md) | [`decideApproval`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/approvals.ts#L281) |

### Models and spending

Budget pages, turn stops, report pages and report cursors read spending data.
The event writer check rejects charges from all four packages.

Admit a call, choose a model and settle reported usage. A personal subscription and a model selection are different choices.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Model selection | Which model can do this task? | [Routing](../../libs/models/routing/README.md), [providers](../../libs/models/providers/README.md), [access](../../libs/models/access/README.md) and [pricing](../../libs/models/pricing/README.md) | [`modelForTask`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/routing.ts#L45) |
| Call admission | Can this provider accept the turn? | [model admission](../../libs/models/decisions/model-admission/README.md), [provider turns](../../libs/models/providers/turns/README.md) and [private requests](../../libs/models/decision-request/README.md) | [`providerTurnAdmission`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/provider-turns.ts#L143) |
| Budget and settlement | How much is charged and can the next call run? | [Limits](../../libs/budgets/ceilings/README.md), [choices](../../libs/budgets/choices/README.md), [budget pages](../../libs/budgets/pages/README.md), [accounting](../../libs/budgets/accounting/README.md), [turn stops](../../libs/budgets/stops/README.md), [replay](../../libs/budgets/replay/README.md), [reservations](../../libs/budgets/reservations/README.md), [settlement](../../libs/budgets/settlement/README.md), [budget actor](../../libs/budgets/actor/README.md), [report pages](../../libs/models/spending/pages/README.md) and [report cursors](../../libs/models/spending/cursors/README.md) | [`applyBudget`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/state.ts#L167) |

### Memory

Recall, save, correct and forget a fact within an authorised scope. Ask Permission to guard the specific operation.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Recall | Which saved facts may be sent with the turn? | [Initial delivery](../../libs/memory/initial-delivery/README.md), [Recall](../../libs/memory/recall/README.md) and [Turn privacy](../../libs/memory/turn-privacy/README.md) | [`prepareLoadedMemory`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/loaded-memory.ts#L74) |
| Changes | Can this fact be corrected or forgotten? | [Change access](../../libs/memory/change-access/README.md) and [write commands](../../libs/memory/changes/README.md) | [`confirmChange`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/memory/change-authority.ts#L21) |
| History | What was previously recorded for this scope? | `libs/memory/history/src/` | [`memoryHistory`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/memory-history.ts#L27) |

### Files

Attach, scan, make available and serve a file. Keep visibility, scan status and retention separate.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Submission | May this member submit the file here? | `libs/files/submission/src/` | [`fileCommand`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/files/commands.ts#L122) |
| Inspection | Do the contents match a supported file type? | `libs/files/inspection/src/` | [`inspectFile`](../../libs/files/inspection/src/types-worker.ts) |
| Refusals | How should a file operation report a refusal or outage? | `libs/files/main/src/` | [`FileRefusal`](../../libs/files/main/src/refusals.ts) |
| Scanning | Which scan result applies to these bytes? | `libs/files/scanning/src/` | [`scanFile`](../../libs/files/scanning/src/scanner.ts) |
| Storage | Where is the content held? | `libs/files/storage/src/` | [`storageClient`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/files/storage.ts#L117) |
| Delivery | Which uploads can the member see and open? | `libs/files/delivery/src/` | [`sendFile`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/files/delivery.ts#L5) |

### Routines

Own schedules, missed occurrences, run eligibility and history. Routine Agent asks Agents for the identity and settings of a shared agent.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Schedule | Which occurrence is due or was missed? | `libs/routines/schedule/src/` | [`recordRoutineMissed`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/ops/src/routine-missed.ts#L284) |
| Routine Agent | Which agent may act for this scheduled run? | `libs/routines/routine-agent/src/` | [`loadAssistantPosition`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/routine-session.ts#L110) |
| Run history | What happened to this occurrence? | `libs/routines/run-history/src/` | [`readRoutineRuns`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/server/src/routine-runs.ts#L104) |

## Platform domains

### Identity

Verify identity and session evidence. Return a verified principal or a clear failure. People owns membership and roles.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Member sessions | Is this a valid organisation session? | `libs/auth/sessions/src/` | [`isOrganisationSession`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/auth/src/config.ts#L119) |
| Workload identity | Which computer is making the request? | `libs/auth/computers/src/` | [`computerCredentials`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/auth/src/credentials.ts#L19) |

### Permission

Enforce business rules with OpenFGA, applied-event receipts and change detection. Allow, refuse or report that a decision is unavailable.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Store selection | Which OpenFGA store and model belong to this silo? | `libs/authz/settings/src/` | [Binding settings](../../libs/authz/settings/src/permissions.ts) |
| Applied changes | Has the permission service applied this change? | `libs/authz/main/src/` | [`memberAuthorisation`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/authz/src/members.ts#L46) |
| Checks at use | Is the earlier decision still valid for this action? | `libs/authz/checks/src/` and [tool access](../../libs/authz/tools/README.md) | [`authorityFence`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/authority.ts#L364) |

### Isolation

Enforce allowed routes with workload isolation, network policy, admission checks and the gateway. Refuse prohibited routes even if a caller knows an address.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Workload boundary | How is the computer contained? | `libs/isolation/workloads/kubernetes/src/`, `libs/isolation/workloads/readiness/src/`, `libs/isolation/protection/src/`, `libs/isolation/qualification/src/` | [`SandboxClient`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/apps/ops/src/kubernetes.ts#L19) |
| Network enforcement | Can this connection reach the approved destination? | `libs/isolation/network/addresses/src/`, `libs/isolation/network/egress/src/`, `libs/isolation/network/https/src/` | [`connectEgressDestination`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/egress-guard.ts#L43) |

### Record

Append conditionally, preserve ordering and support replay. Keep identity stable through retries and verify a lost reply before repeating an effect.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Request identity | Which bytes identify this command or file? | `libs/events/digest/src/` | [Computer file checks](../../apps/computer/src/files/files.ts) |
| File records | Did the Computer receive an upload or keep its existing copy? | `libs/events/files/src/` | [File delivery](../../apps/server/src/files/delivery.ts) |
| Tool arguments | Which JSON values did the member review? | `libs/events/json/src/` | [Remote replies](../../libs/tools/remote/src/reply.ts) |
| Tool revisions | Does a saved list match the reviewed definitions? | `libs/events/tools/revisions/src/` | [Tool policy](../../libs/projections/tools/policy/src/tool-policy.ts) |
| Append outcome | Was the conditional write accepted, refused or uncertain? | `libs/event-store/main/src/`, `libs/events/main/src/` and [saved routine records](../../libs/events/routines/README.md) | [`unavailableAppend`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/event-store/src/append-result.ts#L10) |
| Projection and replay | How is a read table rebuilt from saved events? | `libs/projections/main/src/`, [routine tables](../../libs/projections/routines/README.md), `libs/projections/memory/installation/src/`, [pagination](../../libs/projections/pagination/README.md), [worker selection](../../libs/handlers/selection/README.md) and `libs/handlers/main/src/` | [`ProjectionRunner`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/projections/src/runner.ts#L178) |

### Secrets

Give authorised actions access to the required credential. Keep material out of events, assistant prompts, client logs and build evidence.

| Subdomain | Question | Proposed home | Starting example |
| --- | --- | --- | --- |
| Credential custody | Where are service identities issued and credentials held? | [Certificates](../../libs/secrets/certificates/README.md), [private files](../../libs/secrets/files/README.md), [onboarding keys](../../libs/secrets/onboarding/README.md) and `libs/secrets/main/src/custody/` | [`connectionCustody`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/connection-custody.ts#L37) |
| Credential release | Can this action use the credential now? | [Retention](../../libs/tools/accounts/oauth/retention/README.md), [revocation](../../libs/tools/accounts/oauth/revocation/README.md) and [settings](../../libs/tools/accounts/oauth/settings/README.md) | [`confirmCredentialRelease`](https://github.com/elewa-git/opencrane-new/blob/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc/libs/models/src/credential-release.ts#L183) |

## Keeping the map accurate

When ownership changes, update this guide, the domain paths and event lists in
[area-map.json](area-map.json), and the relevant [dependency examples](domain-dependencies.csv)
together. Check the event lists against the [event catalogue](events.md#catalogue)
at the stated revision. A missing name or a name with two owners needs a decision.
The catalogue and the registry remain the runtime contract.
