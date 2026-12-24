# Migration review and evidence

The [migration plan](migration-plan.md) incorporates the outside review against
`d26d2f6dd`. Line references below are to that revision. Check the current graph
before moving a file. The counts describe the original proposal.

| File | What it establishes |
| --- | --- |
| [This brief](review-context.md) | Owner decisions, evidence and unresolved questions |
| [Phased plan](migration-plan.md) | Proposed order, entry conditions, checks and deferred work |
| [Root architecture](../../ARCHITECTURE.md) | Target folders, responsibilities, Web rules and prerequisite graph |
| [Domains](areas.md) and [ownership data](area-map.json) | OpenCrane structure v2, 14 domains, 36 subdomains and one owner for each of 180 events |
| [Graphs](dependencies.md) and [decision examples](domain-dependencies.csv) | 14 workspace manifests, 45 declared internal dependencies and 44 examples covering 36 directed domain pairs |
| [Backend inventory](backend-moves.csv) | 493 original files under Server, Ops and Models, excluding Markdown, plus two active paths for the pending lifecycle and delegated turn splits |

Use the [pinned source tree](https://github.com/elewa-git/opencrane-new/tree/d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc)
for code and line references. The planning checkout had a different `HEAD`
(`f44219296`). The documents describe the proposal against `d26d2f6dd`.
Use the Git object directly to avoid switching branches.

```sh
base=d26d2f6ddf37b72f0e0c975d12c7f490cb772ffc
git show "$base:plan.md"
git show "$base:AGENTS.md"
git show "$base:docs/process/standards.md"
git show "$base:apps/ops/src/worker.ts"
git show "$base:apps/server/src/models-main.ts"
```

## Decisions to preserve

- Organise by the domains in OpenCrane structure v2. The current names include
  **Agents** and **Routines**. Use subfolders within the owning library. Record
  spans Events, Event Store, Projections and Handlers. Protocol and
  observability support the domains.
- Keep apps small. They can own workflow decisions, UI, transport, process lifetime
  and assembly. A repeated business rule gets a single owner under `libs/`. Remove
  obsolete rules and keep genuinely different decisions separate.
- Only agents initiate model and MCP calls, always through Agent Gateway.
  Only Agent Gateway asks Approver for permission. Ingress routes admin commands
  directly to Admin API. Its permission settings reach Approver through saved
  policy events. Both services scale independently of Web Server and each other.
  Check [the target call path](../../ARCHITECTURE.md#agent-gateway-and-approver)
  against the baseline, where gateway startup still shares a launcher with Decisions.
- Keep one Web app. Put screens under `apps/web/src/app/features/<domain>/` and
  reusable UI under `elements/`. Use `.component.*` filenames, standalone Angular
  and signals. Components render and forward actions. They own no writable state.
- Web's private state library lives under `apps/web/state/`. A `*.store.ts` file
  makes API calls and transforms the result. Shared requests, replies and validators
  live in `libs/protocol` by domain. Only public browser settings can reach Web.
- Keep the event store authoritative. One command makes one conditional append to
  one stream. Preserve access checks, command identity, replay, the event catalogue,
  integer euro cents and one active budget writer. Keep live handlers out of replay.
- Access checks may move unchanged with an individual review. Carry read counts
  only on moves with unchanged code. Import paths, import splits and added JSDoc are allowed. Pause pilot work. Keep npm workspaces and dependency-cruiser.
  The [owner decisions](../../plan.md#domain-cleanup) set out five separate service deployments.

## Findings checked against the source

1. **Confirmed with a counting caveat.** `apps/server/src/chat/child-requests.ts:16`,
   `chat/private-session.ts:8` and `memory/maintenance-root.ts:15` need access code.
   The old map gives 78 distinct pairs back to Server, 47 at runtime, 27 in the
   first affected phase. Moving the checks leaves 28 app pairs, six at runtime,
   including three to Decisions. Extract types and pass in session selection
   and routine budget wiring. Also trace `chat/access.ts:13–14` to provider routes
   and routine wake, and `members/inventory.ts:12` to retained content.
2. **Partly right.** `libs/models/src/authority.ts:7,9` and
   `apps/server/src/members/invitations.ts:8` illustrate 14 reciprocal library
   pairs. `.dependency-cruiser.cjs:27,35` checks file cycles and library imports
   of apps. Reciprocal packages can pass the file check. The revised order needs
   16 final and two temporary import changes. Move `apps/ops/src/gateway-configuration.ts:6`
   with Tools too. `provider-routine-presence.ts` serves member inventory and
   two Models callers. No current Routines caller was found.
3. **Confirmed for the inventory.** `scripts/check-whole-stream-reads.mjs:21,46,173`
   misses new apps and renamed readers and rejects moves. The original 117 moved,
   grouped or split files hold 246 of 279 reads in scope. The repository has 292
   recorded reads plus five rebuild reads. Comparing the end of 16 November with
   19 December gives a fall of 18 across the repository.
4. **Partly right.** `infra/package/chart/templates/apps.yaml:218–235` co-locates
   Server and models. `apps/server/src/models-main.ts:89–91,179,186–205,218,241–243`
   starts a child process. It shares container lifetime with the budget service.
   An earlier Pod move is feasible with packaging work. See
   [deployment conditions](migration-plan.md#6-five-service-deployments).
5. **Confirmed.** `apps/web/src/app/chat/direct-chat-archive.spec.ts:70–93` and
   `welcome/persona-review.spec.ts:367–407` already cover lost replies. Approval
   status uses the original ID in `persona-review.ts:486`.

The 78 and 14 counts include two Split rows with just one package destination.
Excluding all 104 splits gives 75 Server pairs, 45 runtime and 12 reciprocal pairs.
The simulation omits 106 rows with multiple package targets, including four
original Review rows. It follows re-exports and counts local aliases in their
own module. There are 31 direct authority importers and 85 including re-exports.
The simulation cannot prove split files, intra-step moves, builds or deployment.

## Additional evidence

- [Receipt sites and the 18 import changes](migration-plan.md) are listed by step.
  Paths without an app prefix are under `libs/models/src/` except Server's
  `members/` and `chat/` files.
- The [event owner](areas.md#event-ownership) supplies the operation. Look at
  `files/artifacts.ts:48,60` together with `files/commands.ts:145–160`, Memory
  initial, recall and invalidation, departure cleanup, integration and model
  grants, egress admission, gateway configuration and credential release.
- Web has 98 component files, including `ui/fold-loader/fold-loader.ts:3`, and
  100 classes. 41 files fetch and 65 use writable signals. 67 classes use
  signals. Include the helper in `settings/account-screen.ts:41`. Three screens
  make four onboarding reads at `survey.ts:122`, `persona-review.ts:136` and
  `welcome-chat.ts:182,288`. See `angular.json:16,105–106` and both tsconfigs.
- The [infrastructure list](dependencies.md#infrastructure) supplements the 493 original rows.
  One further row tracks `lifecycle.ts` in Computers. Its ten reads moved intact from Ops
  and count once. The [migration plan](../../ARCHITECTURE.md#backend-migration) explains
  why the same file still has several responsibilities.

## Scope

The owner decides which other tickets continue under #1333. Keep Routines and
other parked work stopped. Do not infer permission to enable semantic search,
deploy or change the board from a clean-up request.
