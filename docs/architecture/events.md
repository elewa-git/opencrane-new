# Event catalogue: which event triggers which logic

This file is the **contract** between the parts of OpenCrane 2. Every state change is an event. Every piece of logic is either:

- a **projection**, which turns events into content in PostgreSQL; or
- a **reaction**, which does something and may emit new events.

If it isn't in this catalogue, it doesn't happen. CI checks two things:

- every event type in code appears here, with at least one consumer or the label "audit only";
- every handler in code subscribes only to events listed here.

## Principles

1. **The event store is the only source of truth.** Commands validate and then do **one conditional append** to one stream. They write nowhere else.
2. **PostgreSQL holds content, not truth:** who owns what, installed MCP servers, conversations, budgets and so on. Every table is a **projection** with a checkpoint, and can be dropped and **rebuilt by replay**.
3. **Order is guaranteed within a stream, never across streams.** Each stream is handled by one writer at a time, so projections need no locks. Handlers recheck current state when they depend on another stream.
4. **Projections and reactions are separate.** A replay rebuilds projections only. Reactions (waking a computer, pushing gateway config, sending mail) keep their own checkpoints, are idempotent, and are switched off during a rebuild.
5. **No credentials in events.** Events carry secret *references*. Conversation messages, replies, reasoning summaries, command previews, child results, approval reviews and routine instructions use bounded plaintext fields. A shared storage-safe text rule rejects NUL and unpaired UTF-16 surrogates before append, so PostgreSQL JSONB can store every accepted value. Memory and onboarding answers stay encrypted. Memory text uses a separate key for each fact revision. Forget records a tombstone first, then deletes every revision key and the searchable text.
6. **An event never grants anything.** Permissions come from the OpenFGA projection, which is rebuilt from events like any other.
7. **Idempotency is by event id, not by the event store's duplicate window.** Every projection and reaction records the event ids it has applied (in the same Postgres transaction as its checkpoint), and commands use expected-sequence appends. JetStream's `Nats-Msg-Id` de-duplication only lasts for its duplicate window, is lost on backup/restore, and is **stream-wide** (an id first used on another subject makes the append report a duplicate and store nothing), so it is an optimisation, never the guarantee (found in spike S0.7).
   - A retried **command** is recognised from the stream itself: the envelope carries `commandId` (a non-empty string; optional for older events), and the command checks the entity history it already loads before appending. There is no separate command ledger: a ledger written after the publish leaves a gap, and a ledger restored to a different point than the stream re-runs commands.
   - New command appends require `commandId` and a principal (including system commands). Command ids are scoped to the principal and the entity's subject; a client-supplied idempotency key never becomes a global id.
   - An append whose acknowledgement says `duplicate` is accepted only if it points at the expected subject.
8. **Brief write pauses are normal.** When the JetStream stream leader fails, writes pause for roughly 5–8 seconds while a new leader is elected (measured in S0.7). Commands retry with backoff, and the UI shows the message as "saving" rather than failing.
9. **Money is integer euro cents.** Every amount in an event is a whole, non-negative number of euro cents, in a field whose name ends in `Cents` (`costCents`, `ceilingCents`), never a float in euros, so sums stay exact.

## How events are delivered (NATS JetStream)

- **Layout:** one JetStream stream per silo (`EVENTS`), replicated R3, with unlimited retention and regular backups. **Each entity stream is a subject:** `ev.<stream-type>.<id>`, for example `ev.conversation.123` or `ev.budget.acme`.
- **Conditional append:** a command publishes with `Nats-Expected-Last-Subject-Sequence` set to the sequence it read. If another write got there first, JetStream rejects the publish; the handler reloads and retries. Every message also carries `Nats-Msg-Id` (the event id) for deduplication.
- **Order:** within a subject, messages are strictly ordered. The stream as a whole has one sequence, which gives a global position.
- **Projections:** one **ordered consumer** per projection, filtered by subject (e.g. `ev.member.>`). The projection row and the consumer's last sequence are written **in the same Postgres transaction**, so a restart resumes exactly where it stopped.
- **Reactions:** one durable consumer per silo feeds the dispatcher, which enqueues each event into pg-boss `key_strict_fifo`, keyed by subject and deduplicated by event id. That gives order per stream, parallelism across streams, retries and dead-letter.
- **Reading one entity's history** (to validate a command): fetch the subject's messages, or better, read the entity's projection plus its last sequence and use that sequence as the expected value.

## How a command works

```text
 API / gateway decision / computer report
        │
        ▼
 command handler ── reads projections + OpenFGA (may be milliseconds stale)
        │
        ▼
 conditional append to ONE stream (expected version) ──▶ event store
        │                                                    │
        │ returns the new stream position                    ├─▶ projections (ordered per stream) ─▶ PostgreSQL content
        ▼                                                    ├─▶ OpenFGA projection
 UI waits until its projection reaches that position         └─▶ reactions (ordered per stream, retry, dead-letter) ─▶ new events
```

If a stale read slips past validation, the expected-version check rejects the append, and the handler reloads and tries again.

## Streams

| Stream | One per | Examples |
| --- | --- | --- |
| `org-<silo>` | silo | settings |
| `member-<user>` | person | invited, joined, role changed, removed |
| `ownership-<silo>` | ownership | current owners; appointment and separate step-down |
| `team-<team>` | team | created, members |
| `assistant-<id>` | personal or team assistant | created, settings |
| `computer-<assistant>` | assistant's computer | claimed, ready, suspended, lost, takeover |
| `toolset-<profile>` | computer profile (an image plus Codex built-in tool settings) | changed |
| `conversation-<id>` | conversation | creation, messages and agent activity; older closes remain readable |
| `participation-<id>` | participation | participant additions, removals and conversation closes |
| `personal-<memberId>` | admitted person | private account, survey, persona and welcome content |
| `chat-state-<memberId>` | chat-state | one person’s archive and read choices, tied to a join |
| `permission-<digest>` | one person, server and tool | tool mode set |
| `addon-<requestId>` | add-on request | requested, decided |
| `approval-<id>` | approval request | requested, decided, used, expired, cancelled |
| `decision-<request>` | gateway admission attempt | allow, ask or deny before dispatch |
| `effect-<permit>` | gateway-observed external call | observed, uncertain, resolved |
| `mcp-<server>` | MCP server in the catalogue | registered, discovered, tool modes, published, tools changed, dispatch admitted |
| `mcp-instance-<instanceId>` | private MCP instance | start requested, observed, stop requested |
| `credential-<lease>` | request-bound credential release | released |
| `egress-grant-<subjectDigest>-<destinationDigest>` | one silo, subject and HTTPS destination | destination allowed or revoked |
| `egress-policy-<silo>` | organisation domain list | domains set |
| `egress-<request>` | observed egress | observed |
| `gateway-config-<silo>` | reviewed gateway entries | configuration requested; delivery is not connected |
| `gateway-<request>` | safe gateway evidence | observation recorded |
| `provider-<providerId>` | company model provider | configuration and verification |
| `connection-<user>-<server>-<profile>` | credential connection | consent started, created, refreshed, revoked |
| `connection-company-<server>` | admin company opt-in for one exact installation | opt-in recorded or removed |
| `connection-control-<user>-<server>` | admin block for a member's personal profiles | disabled |
| `view-<reference>` | bounded desktop view or refused control attempt | started, stopped, refused |
| `grant-<resource>` | shared resource (type and id) | given, revoked |
| `budget-<silo>` | silo budget (all ceilings) | ceiling set, reserved, settled, period started |
| `scope-<id>` | brain permission scope | memory written, corrected, forgotten, consolidated, promoted |
| `routine-<id>` | scheduled routine | created, due, paused, retired |
| `delegation-<id>` | delegated child task | started, completed |
| `security-<silo>` | silo | alerts |

## Catalogue

### Private survey progress

| Event | Emitted by | Projections (content) | Reactions (logic) |
| --- | --- | --- | --- |
| `onboarding.survey_step_saved` | admitted member, checked survey step | personal-settings: current encrypted steps and saved receipts | none |
| `onboarding.survey_restarted` | admitted member, checked current progress | personal-settings: new generation with empty current steps | none |
| `onboarding.survey_skipped` | admitted member, checked current progress | personal-settings: skip automatic onboarding on later sign-ins | none |
| `onboarding.persona_revised` | admitted member, complete current survey, expected personal position and generation | personal-settings: current encrypted revision; immutable persona revision history | none |
| `onboarding.persona_approved` | admitted member, exact current revision id and number, expected personal position and generation | personal-settings: approved revision and approval time; older approval remains until another approval | none |
| `onboarding.welcome_started` | admitted member, checked assignment and approved persona when assigned, exact personal position and generation | personal-settings: frozen script, variant, assignment and revision reference | none |
| `onboarding.welcome_answer_recorded` | admitted member, exact next scripted step and expected personal position | personal-settings: encrypted answer and pending completion progress | complete-welcome |
| `onboarding.completed` | onboarding-completion system command, saved final answer and current member | personal-settings: permanent read-only welcome with original answer reference | seed-model-grants: personal Memory read grants for the member and their own assistant |
| `onboarding.welcome_archive_set` | admitted member, own completed welcome and expected archive position | personal-settings: member's welcome archive choice, separate from conversations | none |

These events require schema version 1, the member's exact personal subject and a command id.
Member writes use a matching human principal and the server source. Completion uses the
`onboarding-completion` system principal and ops source. The whole event is at most 16 KiB.
Steps 1–4 store ciphertext, key references and `ciphertextDigest`: lower-case 64-hex
SHA-256 of the exact decoded ciphertext bytes. Parsing and projection recompute it
without keys and refuse missing, malformed or mismatched digests. Text fields are at most 4 KiB;
name/pronouns are at most 200/100 characters and task choices at most 16.
Persona revisions store `encrypted`, `encryptedDigest` and `keyRef` with the same
encrypted-byte check. The save route rejects persona text over 4,096 UTF-8 bytes.
Editing an earlier step removes later answers from current progress. Restart advances
one generation. Historical encrypted answers stay in the event log. These wishes grant
no access and start no model work. Replay copies ciphertext without touching keys.

### Gateway decisions

| Event | Producer | Projections | Reactions |
| --- | --- | --- | --- |
| `credential.released` | internal release audit confirmation; no live route | exact normal-call decision, requester, personal selection/generation, computer/turn/thread, tool, request/permit, scope/account digests, purpose and expiry; legacy six-field records remain non-authorising evidence | none; confirmation proves neither material delivery nor upstream success; replay never releases |
| `egress.domains_set` | Owner/Admin domain setting | audit | gateway checks this list before each connection and during open connections; empty allows all domains; replay opens no connections |
| `egress.destination_allowed` | Owner/Admin destination command | egress-policy, audit | none; historical destination rules do not authorise connections |
| `egress.destination_revoked` | Owner/Admin destination command | egress-policy, audit | none; historical destination rules do not authorise connections |
| `egress.observed` | relay close reaction or admission refusal after a saved dispatch | audit | none; never dispatch on replay |
| `gateway.observation_recorded` | safe gateway log ingest | audit, including unverified JWT failures | none; no asserted requester identity |
| `model.personal_tools_requested` | Models after a complete personal response requests local tools | On the original decision stream, record only the request and decision ids, tool count and digest. A matching set of results can start one new model step on the same authorised turn. | No tool permission, replay or charge. |
| `decision.recorded` | ext_authz, including operation-bound egress; server bridge for budget admission refusals | audit; MCP decisions may carry an exact optional release binding; missing bindings cannot confirm release; decisions feed conversations with turn id, outcome, reason, request id and optional call id and approval id; model budget refusals keep only turn id and reason | egress allows register one private relay only after the final zero-cost spending check; replay opens none; admission is not an observed effect |

Each admission attempt records `requestId`, `route`, `outcome` (allow/ask/deny),
`reason` and `contextDigest`. Verified callers also carry `requesterId`,
`assistantId`, `conversationId` and `turnId`; model allows include `permitId`.
Approval decisions include `correlation.approval`; consumed approvals also include
the server-issued request id as `permitId`, matching `approval.used`.
Unverified identities are omitted. A failed append denies dispatch. Gateway JWT
refusals before ext_authz have no decision event; observation reconciliation belongs
to P3-19. No raw arguments, tokens or credential values appear in this event.

### Organisation, members and teams

Product groups reuse team ids and exact `team-<id>` subjects. Creation and additions
may include `membershipSource` (`local` or `identity_provider`); old events mean
local. Group names cannot contain a NUL character, so accepted events can replay
into PostgreSQL text. Supplied identity-provider membership is read-only to local commands.
Group membership grants neither conversation participation nor personal-memory
access. Each group id is also its paying-group id; shared work never falls back to
the personal default.

| Event | Emitted by | Projections (content) | Reactions (logic) |
| --- | --- | --- | --- |
| `org.created` | install | org | create the budget stream with defaults; generate gateway config |
| `member.command_refused` | command | safe audit history and original-command status | — |
| `member.invited` | admin command | invitations, members (pending) | none; link only, no email delivery |
| `silo.owner_bootstrapped` | authenticated installation-token claim | members, identities | OpenFGA owner/member; seed ownership; emit `assistant.created` (personal); seed model `grant.given`; prepare private personal key |
| `member.joined` | invitation accepted | members | OpenFGA `member`; emit personal `assistant.created` unless `personalAssistant: none`; seed model `grant.given`; prepare private personal key |
| `member.role_changed` | non-owner role command | members | OpenFGA role tuples |
| `member.removed` | reviewed non-owner removal command; optional `reviewRevision` for old events | members | OpenFGA delete; deny access immediately from events; `cleanup-departure` removes groups and personal grants and deactivates personal assistants; suspends idle personal computers, then records completion after OpenFGA receipts |
| `member.departure_cleanup_completed` | departure reaction after saved cleanup and OpenFGA receipts | member audit history; memberId, removalId and sections with up to 100 event ids each for groups, grants, assistant and computer | — |
| `ownership.seeded` | fenced installation migration or bootstrap reaction | current owner set | OpenFGA seed receipt after existing owner tuples converge |
| `ownership.transferred` | Owner command | request only when `awaitingConfirmation: true`; older events add the owner | confirm active successor on their member stream; OpenFGA request receipt |
| `member.ownership_confirmed` | appointment reaction | successor role and owner set | OpenFGA owner tuple and receipt |
| `ownership.stepped_down` | current Owner command | actor becomes Admin; owner set retains at least one owner | OpenFGA delete owner role, retain member/add Admin and atomic receipt |
| `team.created` / `team.member_added` / `team.member_removed` | Owner/Admin command, supplied identity-provider membership, or departure removal reaction | flat group names, membership and grant-source views | OpenFGA `team#member` tuples and atomic receipts |

Ownership commands save requests on `ownership-<silo>`. New appointments count only
after `member.ownership_confirmed` is saved on the successor’s member stream.
Removal and role edits use that same stream, so their conditional appends settle
the order without a database lock. Pending appointments grant no authority. Migration seeds the current active
owners from legacy member events once; the seed append also conditionally checks
the captured global sequence. New writes cannot use a stale seed. Fresh claims
seed through the durable `seed-ownership` reaction. No owner edit is enabled until
seeding succeeds. Acceptance of an Owner-role invitation and rejoining an active
member are refused. Recording an invitation grants no authority; the members
projection preserves an active member's identity and role when they are invited
again. A Member/Admin role change saved while the target is an Owner records a receipt
without changing the owner role in either projection. OpenFGA role jobs wait for receipts
for earlier relevant ownership events. Appointment jobs wait for receipts for earlier
membership and role events for their target. Owner-role values and removal of
an Owner remain rejected. Non-owner role commands use the
[member role interface](../api/members.md#change-a-member-or-admin-role).
Step-down requires another owner whose member events show active membership. Ownership adds no conversation, memory, group or resource grant.
The [ownership interface](../api/ownership.md) exposes the original event receipt,
recorded actor/target/time and both projection statuses, without a second ledger.

`member.command_refused` uses `memberaudit-<memberId>`, never the membership stream.
It stores a SHA-256 digest of the original command id, safe member and invitation
ids, an operation, an input digest and a bounded reason. It never stores the raw
original command id, which may contain private details despite its id format.
Its command id includes the person, operation, target, reason and UTC day.
It grants no access and has no membership or OpenFGA subscription. Refused owner
invitations leave membership and ownership streams unchanged; their separate
audit event still advances the position of the whole event log.
The audit worker reads the whole log and includes it in organisation history.
A saved business event takes precedence over refusal evidence in command status.

`member.invited` pre-allocates `memberId`; invitation and acceptance share
`member-<memberId>` so one conditional append settles concurrent acceptance.
Bound invitations carry `invitedIdentity` (OIDC `issuer` and `sub`). Email-only
invitations omit it and record `identity: { issuer, sub }` in `member.joined` when
accepted. Both require `expiresAt` (an ISO timestamp with offset). The command
refuses invitations without an expiry. Email is contact data, never proof of identity. The server
also checks the session organisation against its configured organisation and
every event's silo against its configured silo. It accepts only the latest,
still-pending invitation, before its expiry, using its email and role.
Fresh acceptance also requires a verified session email equal to the invitation
email after trimming and ignoring case. The inviter must still be an active
Owner or Admin. A removed stream or earlier different identity cannot be reused.
The final access check watches the joining member, inviter and ownership streams.
General sign-in exceptions do not bypass the exact organisation check here.

Email create/renew records no `invitedIdentity`; `memberId` identifies the pending
email record. These events grant no access. Acceptance keeps that id, checks that
the account is not already active in the silo and binds its issuer and subject.
The [member API](../api/members.md#email-only-invitation-acceptance) owns the contract.

Invitations can record `personalAssistant: provision|none`. Acceptance copies
that choice into `member.joined`. A missing choice in an older invitation means
`provision`. The accepting person cannot supply or change it in the request.
The `create-assistant` reaction skips joins with `none`, so those joins create
no personal assistant or computer. Bootstrap and older joins without the field
keep their existing assistant creation. Repeated delivery keeps the same assistant id.

`member.joined` from this command always carries `invitationId`. The command id
is scoped to the accepting principal and member subject. An exact retry returns
the earlier sequence without appending, even after invitation expiry. A removed
stream refuses all joins, including repeats; no retry restores membership.
Changed invitation/display-name arguments with the same key are refused. A race
with another command reloads history and returns a refusal without a second
append; the caller can retry after reconsidering the result.

Owner decision, 2 October 2026: production installation prints a one-time token
with a 24-hour expiry. Only its hash and expiry live in a private local file.
`POST /api/silo/claim` requires a same-origin authenticated session from the
configured Zitadel organisation. The token creates the first owner of a fresh
silo. Any membership history disables bootstrap, including pending invitations
and removed members; an existing member cannot claim ownership with the token.
One conditional append at expected sequence zero across `member-*` records
`silo.owner_bootstrapped` on `member-bootstrap-owner`, including that OIDC
identity and owner role. Identity bindings live on member streams, so this same
append checks that the claimant's binding stream and all other member streams
are still empty. Concurrent claims or membership writes cause a conflict without
an event or token consumption. Historical owner refusals retain `owner_exists`
or `token_used`; other membership history returns `members_exist`.
Ownership transfer belongs to #24. Neither the token nor its
hash is event data. Projection/reactions treat this event as a joined owner,
including identity binding, personal assistant and initial model grants. The
model process seeds the installation's default paying group as for every owner.
The dev stack retains its explicit invitation/join bootstrap for the privately configured owner test user.

### Assistants and computers

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `assistant.created` | reaction or admin | assistants (owner, kind, scope, fixed team payer) | OpenFGA `acts_for`; claim one computer; personal model defaults or explicit team resource `grant.given` |
| `assistant.settings_changed` | owner, admin or departure deactivation reaction | assistants (model, persona, tools, active) | update the computer's configuration on next wake |
| `computer.claimed` | server (claim intent) | computers (generation, token id) | reconciler creates the claim and delivers the committed credential |
| `computer.ready` | reconciler (Pod ready, credential delivered) | computers (Sandbox and Pod UIDs) | deliver queued messages and decisions |
| `computer.turn_started` / `computer.turn_closed` | server turn command | chat admission and idle-suspend checks; native computer-root read indexes and internal admission limits | chat starts bind the message, thread and `executionMode`; routine starts retain distinct `messageId`/`turnId` and allocated `rootId`, with optional provider/model identity; native starts bind root and ancestry, copying `sharingClass` for shared-only roots without granting authority; closed is permanent; a chat budget refusal retains `budgetStopId` for reliable decision recording; optional `nativeTermination: turn_completed` records a matched native terminal reply, never socket loss, admission refusal or requested cancellation |
| `computer.suspended` / `computer.resumed` | server or idle/departure worker (suspend intent) | computers (resume has the rotated token id) | reconciler applies operating mode; resume delivers refreshed credentials |
| `computer.lost` | server (Pod gone) or departure worker (confirm an existing loss) | computers | mark in-flight effects of this computer `effect.uncertain`; re-claim only the current loss, unless its personal owner was removed; departure confirmation advances the computer stream to reject earlier pending claims before cleanup completes |
| `computer.retired` | server | computers | delete snapshots after retention |
| `computer.view_refused` | authenticated proxy | audit | Safe refusal metadata on `view-<attemptId>`; no connection or lifecycle effect. The additive reason `unavailable` means access checks did not answer within the 5 s retry window, or the member lookup was unavailable. |
| `computer.view_started` / `computer.view_stopped` | authenticated proxy | audit | Audit on `view-<sessionId>`; no lifecycle effect or replayed connection. Start records a maximum two-minute ticket and stop records its reason. The additive reason `unavailable` means there was no confirmed access for 10 s, either before the first valid lease or after a lease lapsed. |
| `takeover.requested` | internal requester command | computer control summary, server bridge reaction, audit | Record intent on the computer stream with a conditional append. Refuse new work, deliver the signed bridge gate and request the root supervisor stop. No writer is enabled. |
| `takeover.refused` | authenticated server command | audit only | Save one refusal on `view-<attemptId>` with actor id, originating conversation id, validated input digest and fixed `requester_only` or `control_conflict` reason. Recheck current access before writing and retain its deadline through readback. Check the other command outcome inside the same conditional append. Reuse requires the same actor and request. Project the verified actor as requester for conversation history. Never append to the computer stream or change work, control or viewing. Uncertain audit storage returns unavailable. |
| `takeover.pausing` | server bridge reaction | computer control summary, audit | Save matching bridge acceptance and root executor exit on the computer stream with one conditional append. Keep work denied while waiting for complete quiet proof. |
| `takeover.paused` | server bridge reaction | computer control summary, audit | After saved pausing, save a current bridge quiet reply and complete root receipt with the saved supervisor epoch. One conditional append; work and writer access stay closed. |
| `takeover.failed` | server failure command; deadline caller deferred to PR 2h | computer control summary, audit | From requested or pausing, save the bound `pause_timeout` reason with one conditional append. Work and writer access stay closed. |
| `takeover.started` | internal requester lease command; old live-view records | computer control summary, audit | A new record requires saved quiet proof, the same requester and computer generation, one writer session, and an expiry no later than the original two-minute deadline. Old shapes remain unverified and cannot grant a writer. |
| `takeover.renewed` | internal requester lease command | computer control summary, audit | Extend only the current writer session after fresh access checks, never beyond its original deadline. A returned or expired lease cannot renew. |
| `takeover.return_requested` | internal requester command | computer control summary, audit | Close local writer input before the conditional append. Keep AI work paused; a lost reply is resolved by reading status. |
| `takeover.closure_unknown` | internal server closure command | computer control summary, audit | Local writer input is closed, but final delivery has no Pod drain proof. Keep work paused. Save the requested end reason to check identical retries, without treating it as a proved end reason. |
| `takeover.ended` | internal server closure command; historical live-view record | computer control summary, audit | Save the exact end reason only with a Pod input-drain receipt. A returned lease may permit a separate checked start; abnormal ends keep work paused. Old shapes stay unverified. |
| `toolset.changed` | admin command (publishes a computer profile) | toolsets | notify admins for review; computers adopt it at their next claim or resume |

Computer credentials are short-lived signed tokens. `computer.claimed` and
`computer.resumed` store only the active token id; the signing key is deployment
configuration referenced by file path, and no token value is event data. The
Sandbox UID is the durable Kubernetes identity: native suspension and Pod
replacement keep it and the computer's PVC while `generation` advances after loss.
Commands decide from one stream snapshot and conditionally append before any
Kubernetes effect. A duplicate or conflict returns committed state and token id.
The reconciler retries committed intent after restart. `computer.ready` records
its owned Pod UID; readiness changes alone never emit loss. Pod absence or UID
replacement emits `computer.lost`. Old event shapes remain readable; new readiness
observations include both UIDs. Suspension revokes access immediately at the gateway;
turn tokens bind to the committed computer token id and cannot survive rotation.

There are two kinds of tools, so two events. `mcp.tools_changed` is for a registered MCP server's tools. `toolset.changed` is for the computer's own tools: a new computer image (CLI programs, runtimes, local stdio MCP such as Playwright) or Codex built-in tool settings (`shell`, `apply_patch`, `web_search`, `view_image`, `spawn_agent`). It goes on the profile's own stream rather than on each computer's, because one admin command changes every computer that uses the profile and a command appends to one stream only. Hosted built-ins such as `web_search` are allowed or stripped by the gateway on the model request.

Ready and resumed events carry the claimed `computerId` and `generation`.
Generation is optional in the schema so older events remain readable. Model
authorisation requires the signed generation to match the current claim and an
explicit matching Ready event. A historical resume grant inherits its claim
generation; it still requires its rotated token id and a newly observed Ready event.

### Conversations and agent activity

The conversations projection records one reference for every global event position,
including private memory records and reply deltas. Conversation and participation
closing records retain their conversation id; other streams cannot enter selected
conversation facts. Decisions first prove that the covered range has no gaps, then
check selected references against saved events. Individual and batched replay use
the same inclusion rule. Gateway decisions and approval reads load the facts they
need and read at most 64 later unprojected global positions. A longer gap requires
an already complete summary or returns a visible catch-up refusal. Access and
refusal rules remain in the typed models code.

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `conversation.created` | command | conversations (immutable `mode`: `agent_session` binds one assistant and may carry the internal `routinePreparation` claim/worker binding described below; `direct` records exactly two distinct `participantIds`, including `createdBy`, with no assistant; `group` records 2–97 distinct people including the creator on new writes (older 100-person records remain readable) and optional paired group snapshot fields, with no assistant or payer; group creation commands are deferred; missing mode in older assistant events reads as `agent_session`; strict `contextKind: shared_child` binds a fixed payer, origin and 1–97 original parent joins including creator; internal creation checks the saved parent request) | OpenFGA explicit participants and group or shared-child creator; creation and participant jobs share the conversation id |
| `conversation.child_requested` | reviewed child start API | no feed row; a rebuildable reference index finds unfinished requests without text or audience; the event keeps frozen original parent joins and a 1–1,000 cent upper bound | the route creates the child and first input; guarded recovery continues through activation; retried POSTs complete missing creation and input; bridge delivery stays held |
| `conversation.child_start_failed` | opencrane-server, system principal; may record after parent close | no feed row; child-requests-v4 marks the request failed with attempt 1–3, create/first_input/activation stage and access_refused/conversation_closed/record_changed reason | recovery stops; requester-only status shows the saved failure; outages and applying access save nothing |
| `conversation.child_retry_requested` | opencrane-server, original requester | no feed row; child-requests-v4 clears the matching saved failure | recovery resumes missing stages with original ids and choices, at attempt 2 or 3; children remain held |
| `conversation.child_activated` | internal server command, original requester | no feed row; binds exact saved intent, creation, first input, assistant, payer and current attempt; child-requests-v4 retires only the matching candidate | no reaction; child execution remains held pending root allocation and first-start recovery |
| `conversation.child_result_published` | reviewed human publication command on the immediate parent | one plaintext `utterance` entry; credits `publishedBy`; stores child, final/interim kind and review digest; sourced entries retain result id/position and turn; human interim text needs no result; HTTP and sockets show only text, author, kind and content type | none; never starts a turn |
| `participant.added` / `participant.removed` | creator add/remove or non-creator self-leave on `participation-<id>`, with an expected access position; legacy conversation subjects remain readable | conversations, participant intervals with global join/end positions and event ids; child changes record review position and explicit child-only additions | OpenFGA participants and applied receipts; chat sockets, history, files, desktop and approvals check saved changes before IAM catches up |
| `message.posted` | person, or the system for routines | messages; optional `attachmentIds` bind up to 100 clean uploads from that person and conversation to the same message; older messages without this field remain readable | browser delivery (WebSocket) in every mode; a person's first message in any mode ends the extra time on their personal computer; only `agent_session` dispatches to its assistant's computer and wakes it if suspended |
| `agent.memory_context_recorded` | server (trusted) | private turn identity, generations, reference additions, scope positions and bounded byte counts; no text; excluded from the public conversation feed | server turn summary; the live bridge polls personal correction/forget causes and sends saved invalidations to the exact pending private turn; withdrawal after completion leaves it ended; replay creates no dispatch permission or Stop |
| `agent.turn_started` / `agent.turn_completed` / `agent.turn_failed` | bridge (reported); server close cleanup (system terminal only) | activity (`executionMode` on starts; `stop_interrupted`, `model_error`, `model_output_limit` (model response length limit), `model_access_refused` (model grant refused), `bridge_restarted`, legacy `bridge_interrupted`, `restricted_tool_refused` or `conversation_closed` on failures) | browser (WebSocket); notify on failure; close personal computer turns on completion or failure |
| `agent.private_exited` | bridge, after supervisor exit confirmation | close cleanup waits for this record for isolated restricted work on a live computer; personal Memory ends on its terminal report; excluded from the public conversation feed | no private reply bytes; no new turn or spend |
| `agent.turn_stop_requested` | member command or stop-budget-turns | activity; freeze partial text at this position | bridge removes the turn's grants and tool lists, cancels waits and aborts local requests before interrupting; queued turns do not start; browser keeps saved partial text on replay; server tells the original browser to clear a delivered private reply, even after a late completion |
| `agent.message_delta` | bridge (reported) | messages | plaintext `utterance` deltas; adjacent reports for the same reply may share one event, with original sequence/digest receipts in report.preceding; browser replay with positions and generations |
| `agent.message_completed` | bridge (reported) | messages | browser (WebSocket). Plaintext deltas are retained for gap-free replay |
| `agent.output_lost` | bridge (reported) | activity | browser (WebSocket); never replayed into context |
| `agent.reasoning_summarised` | bridge (reported) | activity | browser (WebSocket) |
| `agent.command_ran` | bridge (reported) | command digest, exit code, optional fixed plain label and optional `view` holding `preview` containing a redacted command preview; older events have no view; no plain arguments, environment, output or tokens | current conversation members through history and WebSocket; audit and admin views omit `view` |
| `agent.file_changed` | bridge (reported) | activity | browser (WebSocket) |
| `agent.tool_call_started` | bridge (reported) | call id, server id and tool name; no arguments | conversation feed; browser (WebSocket) |
| `agent.native_consent_refused` | bridge (reported) | native request id, named server, bound turn and explicit unsupported refusal; no consent text | conversation feed; browser (WebSocket); grants no permission |
| `agent.native_request_refused` | bridge (reported) | conversationId, turnId, nativeRequestId, requestKind (shell/file_change/permissions/user_input/other), outcome (declined/unsupported); no command, path or prompt | audit only; no chat display or permission grant |
| `tool.dispatch_started` | models process | requestId, serverId, connectionId, gateway generation, recordDigest and reviewRevision; optional remote_https adapter; no request bytes | Consume one published tool permit on `decision-<request>` before sending. Replay never sends a call. |
| `tool.dispatch_recorded` | gateway log ingest or models process | linked request id, call, server, UTC times, duration and dispatch evidence; strict adapter binding names the decision, start, connection, generation, record digest and review revision; adapter_response_received proves responded, not tool success; adapter_transport_uncertain stays outcome_unknown; adapter_dispatch_refused proves not_dispatched before any connection opens and permits a requester retry; generic gateway evidence cannot settle a remote_https start; `not_dispatched` with `dispatch_refused` closes a confirmed start when a later check refuses before sending; no arguments | conversation feed; browser (WebSocket) |
| `approval.retry_requested` | requester command | unchanged approval after verified non-dispatch | approval read state; one replacement permit |
| `agent.tool_call_finished` | bridge (reported) | call id, server id, tool name, completed/failed status and optional duration; no result or error text | conversation feed; browser (WebSocket) |
| `agent.file_publication_started` | server before publishing a completed turn’s files | binds the turn to the SHA-256 digest of its ordered artifact list | none; exact retries keep the original file count and byte allowance |
| `file.uploaded` | member upload, assistant publication or explicit screenshot after a scan found no malware | conversation files, conversations, optional `scanWarning` of `outdated` for a member upload | deliver uploaded bytes over the bridge; assistant publications already exist on the computer |
| `file.rejected` | upload or screenshot command after an infected verdict | conversations | refuse the upload clearly; no bytes stored |
| `file.delivered` | command after the computer acknowledges verified bytes | conversation files, conversations | browser may show the workspace path and delivery outcome (`saved` or `kept_existing`); reconnects skip acknowledged files |
| `conversation.closed` | saved on `conversation-<id>`; older `participation-<id>` closes remain readable | conversations | queue cancellation, turn Stop and terminal repair through the bridge watcher |
| `conversation.archive_set` | own state POST: conversationId, memberId, joinEventId, archived; exact human principal and member subject | conversation_list_state in the conversations projection; set this join’s archive choice | none; excludes shared feeds and OpenFGA |
| `conversation.read_advanced` | own state POST: conversationId, memberId, joinEventId, throughPosition, throughEventId; exact human principal and member subject | conversation_list_state; verify the visible row’s identity and keep the furthest read position within this join | none; excludes shared feeds and OpenFGA |

The computer sets `agent.command_ran.activityLabel` from fixed program names and
simple shapes: `ls`, `rg`/`grep`/`find`, `pdfinfo`/`pdftotext`, a
`python`/`python3` script ending in `.py`, `dot`/`mmdc`, or
`npm`/`pip`/`pip3 install`. These produce the fixed labels in
`libs/events/conversations/reports/src/command-activity-label.ts`. Other commands get `Ran a command`.
Arguments, environment, output, tokens and file names never enter this field.
The computer may send a masked `preview` beside that label. The bridge keeps it
in memory only; a restart before delivery leaves the label alone. The server
saves that redacted preview as `view` holding `preview` in the event and conversation feed. A current member
reads the view through the same history and live access checks as message text.
An administrator without conversation membership and a removed member cannot read it.

Assistant publications carry `turnId` on their file records. After the upload checks,
`agent.file_changed` names the published upload path. A refused publication instead
uses `path: unavailable`, `changeType: deleted` and a fixed `reason` from the upload
inspection codes or `infected`. Refusal records contain no workspace paths or bytes.

Screenshot files use the same `file.uploaded` / `file.rejected` contract. Their
optional `screenshot` metadata records `computerId`, positive `generation`, UTC
`capturedAt`, `width` and `height`; the existing fields retain conversation,
author (`uploadedBy`), PNG MIME type, size, object key and SHA-256. Ordinary uploads
omit this metadata. Only the authenticated capture path supplies it. Capture uses
one bounded framebuffer request on an explicit member command; replay never captures
pixels or scans bytes again. Screenshot reads require current conversation participation
and membership.

Bridge reports describe activity and grant no authority. The separate server turn
command binds the requested message to its Codex thread, requester, task and
execution mode on the computer stream. A terminal server event is permanent.
The same stream prevents idle suspend while an admitted turn remains open.

Private team turns use a fresh process and ephemeral thread. After a bridge
restart or Pod replacement, every unfinished private turn fails, including one
that was prepared but never executed. It never runs again without a new message.
Memory-free and personal Memory turns keep their persistent Codex thread: prepared turns retry with
a fresh grant, while turns with an execution marker fail and never repeat.

For isolated work, the journal on the computer's disk holds only report sequence,
type and ids, marked `memoryOnly: true`. Reply text remains in bridge memory until an
acknowledgement or a reconnect position confirms storage. A replay whose text is
gone becomes `agent.output_lost`. Reports retain per-computer sequence numbers,
stable event ids and per-conversation predecessor checks. Reconnect uses the
largest contiguous committed position. A lost-output replay over an already
stored text report is a duplicate; it does not replace that saved text.
Personal Memory replies stay in the journal for ordinary replay. Withdrawal clears
the affected turn from local replay and disk before confirming clearance. It does
not erase replies already saved in the conversation.

After admission, the server rebuilds context from conversation events with its
own ten-second read budget. Only the requester's earlier human messages start
exchanges. Completed replies may arrive after the next message was posted.
Whole newest exchanges fit within 24 KiB of JSON. Unfinished or lost-output
exchanges include only their time and `not_completed`, without request text.
Deltas, reasoning, tool results, files, approvals and decisions are excluded.
Context goes only in an admitted private start acknowledgement and is never
stored. Memory-free turns receive no earlier private context.

### Tools, approvals and effects

P3-2 approval requests include expiry, `lossless-json-v1`, server/tool/schema,
connection/profile and policy-sequence bindings, plus a bounded plaintext `review` and its existing review digest. Only reviewed scalar
arguments enter that review; other tool arguments remain represented by their digest.
Requester decisions and consumption append conditionally to `approval-<id>`.
Expiry (24 hours) or a closed logical turn prevents use; a changed reviewed binding
cancels. Consumption is terminal even if its acknowledgement or forwarding fails.
Readers replay these streams; replay never forwards or releases credentials.

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `tool.approval_requested` | decision service (mode Ask) | approvals (optional dispatchBinding hash binds the reviewed backend and instance generation) | notify the requester; approval card |
| `approval.decided` | requester | approvals | deliver the decision to the computer (wake it) |
| `approval.expired` | timer | approvals | tell the computer |
| `approval.cancelled` | decision service / approval reader | approvals | close the card when its logical turn or binding changes, or a matching saved takeover cancels unused consent; optional typed `cancelReason` records a proved cause |
| `approval.used` | decision service (single use) | approvals | — |
| `effect.observed` | gateway log ingest | audit, usage | Charge reported usage once. Raise `security.alert_raised` for a missing or mismatched permit. |
| `effect.uncertain` | settle timeout or `computer.lost` | audit, effects | notify for manual resolution |
| `effect.resolved` | Owner/Admin | audit, effects | Settle or close the call with recorded evidence. |

### MCP catalogue, grants and connections

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `addon.requested` | active member | add-on requests: name, purpose, optional link, requester and time | none; a request grants no access |
| `addon.decided` | owner or admin | add-on requests: reviewed tool reference or short decline reason | none; a decision grants no access |
| `mcp.server_registered` | admin | catalogue (draft; transport kind and optional catalogue reference) | remote: validate SSRF and discover; hosted installation: queue a private image check, which refuses absent trusted inputs; older hosted: review startup contract |
| `mcp.oauth_configuration_recorded` | trusted OAuth settings editor | OAuth change status and digest on the server stream; no secrets | A changing record refuses company preflight. A ready record permits it only when its digest matches the loaded settings. Both records advance the position checked by a conditional routine send. |
| `mcp.image_check_requested` | admin | exact registration, digest, platform, next attempt and expected stream position; catalogue sequence only | Admission reads reset to checking after a failed or expired result. The worker queues the saved attempt for a private check; replay never calls the scanner. |
| `mcp.image_scan_claimed` | models system principal | exact silo, server, image, original attempt and random claimant id; catalogue sequence only | One conditional append claims the scan before any image bytes are prepared. Only its fresh appender may scan. A saved claim without a result prevents another scan after a restart. No discovery, start or dispatch. |
| `mcp.image_checked` | models system principal | dated signature, licence, vulnerability and malware receipts; catalogue sequence only | Admission reads fold the first matching result for each requested attempt. No discovery, scan, start or dispatch. Replay preserves dates and policy revision. |
| `mcp.server_discovered` | reaction | catalogue (exact tool snapshots, digests, check and expiry dates, server identity and rejection reasons; old undated records remain unavailable) | — |
| `mcp.hosted_start_observed` | models after checking the admitted image and exact workload identity | catalogue (image digest, platform, Pod UID, workload specification digest, run generation and earliest admission expiry; immediately closes the old review and publication) | capture fresh definitions through the checked discovery transport; no call is admitted by this event |
| `mcp.server_reviewed` | Owner/Admin | exact catalogue, connection, account mode, optional read-only identity tool and tool review digests with chosen modes | restrictions apply immediately; widening disables publication |
| `mcp.catalogue_checked` | models catalogue watch on startup, failure or a check before expiry; remote membership comes from bounded same-silo catalogue rows | catalogue (checked saved definitions for the exact server and silo; unchanged checks preserve policyRevision, failed checks advance it and clear expiry while retaining unchanged publication and its acknowledgement; actual drift remains held) | old approvals cancel on their next read after a failure, even if evidence was renewed meanwhile; personal OAuth consent becomes usable again after unchanged recovery of the same acknowledged publication |
| `mcp.server_rejected` | reaction (validation failed) | catalogue (rejected, with reason) | notify the admin |
| `permission.tool_mode_set` | signed-in member for their own tool | personal tool permissions: Allow, Ask or Block, member, server, tool and saved time | none; narrows admin rules for later calls |
| `mcp.tool_mode_set` | Owner/Admin | tool modes per installed connection and tool revision | next ext_authz call reads current policy |
| `mcp.dispatch_admitted` | models process | catalogue write position only; preserve tool rules, policy revision and check dates | Order one-use send admission with policy and hold changes on `mcp-<server>`. Replay never sends a call. |
| `mcp.server_published` / `mcp.server_unpublished` | admin | catalogue and exact publication intent; a new intent advances this server’s approval revision and holds a callable publication | `prepare-gateway-configuration` orders publication jobs per silo; withdrawal alone prepares nothing; no preparation during replay |
| `gateway.configuration_requested` | ordered publication handler | serial generation, complete reviewed tool entries and source positions | models leader delivers and probes only the latest current record; no replay delivery or call admission |
| `gateway.configuration_observed` | exact response from the live gateway child | generation, recordDigest, configDigest, processRef, outcome, observedAt | evidence only; no call admission or Ready read |
| `mcp.configuration_observed` | live gateway delivery after an exact observation | original publication, review, source position, fragment and gateway digests, generation and process reference | save one receipt per exact gateway observation and publication on the server stream; refresh its process and generation after live confirmation; enable the first publication or restore a drift hold only for the current reviewed publication and fresh evidence; preserve policyRevision and cancelled approvals; no Ready read |
| `mcp.tools_changed` | catalogue check detects changed definitions, declared cost, approval details or remote revision declaration; local dispatch closes before append and stays closed if saving fails | catalogue (before/after snapshots, dated new catalogue, changed policyRevision and durable drift hold) | shared policy denies calls and cancels old approvals on their next read; the models watch closes dispatch before saving drift; legacy publication cannot clear the hold; restoration needs an exact new review, publication and gateway receipt while evidence is fresh |
| `mcp.instance_start_requested` | reserved lifecycle command; wake is refused for now | exact personal instance identity, installed image, run and original change; 20-second deadline | none; no workload or release handler |
| `mcp.instance_observed` | authenticated, run-bound lifecycle worker | matching run, Pod UID, checked workload and expected sequence; system principal and change id for new reports; starting, failed, stopping, absent or unknown; no callable state | none |
| `mcp.instance_stop_requested` | current owner or admin command | close the exact run with its original start and stop references; `owner_stop` requires the instance owner, while `admin_stop` records the acting admin | `stop-mcp-instance` checks the saved current run, stops its exact Kubernetes workload and records absence when configured |
| `grant.given` / `grant.revoked` (a typed revoke removes only that kind; old untyped revokes remove all matching kinds) | admin or owner; initial model grants from reaction or upgrade; departure revocation reaction | grants | OpenFGA tuples |
| `connection.company_opt_in_set` | explicit admin opt-in/removal command | company control fold binds silo, server, installation and registration revision; defaults to disabled | no grant, credential, selection, release or provider call |
| `connection.selected` | explicit requester personal/company select/clear command | selection fold binds the requester, server, installation and checked profile revision; personal choices may name allowedAssistantIds (absent means only the owner’s personal assistant); each list change raises the same choice revision; company choices also bind silo ownership, generation and a verified account digest; clear chooses nothing | no grant, custody read, release or provider call |
| `connection.created` | personal or opted-in company bearer create, or authenticated personal callback confirmation after private staging | company variant requires siloId, custodianId, company ownership/purpose, generation 1, registrationRevision and optInRevision; personal bearer activation can retain checked read-only identity-tool and account evidence; legacy and company bearer identity stays unverified; a verified company variant records issuer, subject, actual scopes, expiry and configuration digest after private confirmation; personal OAuth requires the preceding consent and callback claim and records whether consent supplied refresh material as optional `refreshable` evidence | live cleanup retains current references; replay reads no custody and calls no provider; the live company reader checks the saved credential's exact custody identity; no automatic reaction |
| `connection.oauth_started` | authenticated personal consent route after private preparation and current owner checks | exact attempt reference, binding and state digests, UID/version and original expiry only | no activation, selection, custody read, URL return or provider request on replay; no reaction |
| `connection.oauth_exchange_claimed` | authenticated personal callback after exact consent validation and private code staging, or internal refresh claim after saved start and current access and exact generation checks | one conditional claim on the personal profile for its exact live worker; refresh pins current custody, preceding attempt and a fixed 60-second expiry | no provider send, activation, selection, custody read or other effect on replay; no reaction |
| `connection.refresh_started` | trusted turn or tool-call refresh start/join command after current owner, configuration, due expiry and exact private refresh availability checks | one attempt binds the current generation, profile position, configuration digest and actual scopes; competitors recover its reference | retains account and generation; an unfinished attempt makes the account unavailable; the live caller claims and saves the replacement separately; no provider send, selection, release or replay effect; no reaction |
| `connection.refreshed` | personal or company bearer rotate command, or internal verified OAuth refresh save after private staging | connection fold replaces the exact reference at the expected generation and revision; company rotation retains the silo, custodian, installation and opt-in revision and stays unverified and unselected; OAuth requires its matching start and claim and retains the account and scopes; a changed personal bearer account blocks the replacement | the live OAuth save first retains an unexpired old access token privately, then retires the old generation and reply; live maintenance removes the access-only copy after its saved expiry; `cleanup-connection` confirms personal bearer rotations and removes superseded exact generations under the shared profile lock; company copies are retained; never release on replay |
| `connection.revoked` | personal profile owner command, including internal OAuth revoke | connection fold invalidates the profile and any refresh claim at its expected revision | retain material in the command; `cleanup-connection` removes invalidated bearer generations under the shared profile lock; the private OAuth worker uses the saved revoke for one provider attempt and retirement of earlier token copies, even after member removal; no provider call on replay |
| `connection.operation_closed` | live staged-secret reconciliation after its private append deadline | connection fold keeps the current reference and reserves the closed generation number | conditional append at the stage's expected profile position blocks a delayed save; exact UID/version deletion follows confirmation; no replay effects or provider outcome claim |
| `connection.disabled` | current admin command | member/server control stream blocks all personal profile saves, including new profiles | no deletion, enable or credential release; owner reconnect cannot clear the block |

First OAuth confirmation uses the exact saved private reply, never caller-supplied account,
scopes or lifetime. It stages generation 1 before one conditional append, checking current
membership, configuration, policy and admin blocks at publication. Duplicate confirmation
recovers the original receipt before reading expired consent. Receipts grant no use and
always report `callsAvailable: false`. No token value or token-derived digest enters an event.

Private instance starts identify the silo, user, opaque profile, server and
`startupAccessGeneration`. This positive integer counts versions of the profile's
startup access material; it contains no secret value. The separate `runGeneration`
counts process starts for that fixed identity.

### Budgets (single-writer actor per silo)

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `budget.ceiling_set` | admin | budgets, stop-budget-turns | zero or binding lowered ceilings request affected turn stops |
| `budget.root_allowance_set` | budget actor | budgets | — |
| `budget.root_stopped` | budget actor | budgets | — |
| `budget.reserved` | budget actor (inside `ext_authz`) | budgets | — |
| `budget.reservation_expired` | budget actor at expiry | budgets | — |
| `budget.call_dispatch_admitted` | budget actor at the final gateway check | budgets | — |
| `budget.settled` | budget actor (on usage, resolution or confirmed non-dispatch) | budgets, usage | — |
| `budget.period_started` | timer (00:00 UTC on the 1st) | budgets | — |
| `budget.exhausted` | budget actor | budgets, stop-budget-turns | request affected turn stops; computer interruption delivery is separate |

A root is one turn's fixed allowance. `budget.root_allowance_set` binds rootId,
requesterId, conversationId, turnId, threadId, assistantId, computerId, generation,
payingGroupId and allowanceCents (1–1,000). Allocation holds no money.
For a personal nightly scope, its maintenance binding names the saved night,
scope, input key, frequent automation task, model, provider, tariff and binding position.
The allowance is exactly 100 cents and starts no call or computer.
Optional preparationDigest binds routine preparation to its frozen occurrence, exact saved
creation/input and provider/model/tariff choice. It is an immutable SHA-256 fingerprint;
older roots and child roots omit it. Allocation starts no execution.
`budget.reserved` keeps the call identity for audit and retries. The actor now
writes `amountCents: 0`. It neither predicts the price nor sets money aside.
The optional `rootId` links reported charges to the shared allowance.
Rooted calls also save optional `retryDigest` and `bodyDigest` SHA-256 values.
Internal native calls hash `[silo, "native", callId]`, using the verified internal call id.
Their saved `accessExpiresAt` is the original access expiry in Unix milliseconds.
Recovery checks that expiry before saving a decision and during dispatch checks,
including after a writer restart. Older native calls without it refuse recovery.
The original two-second access limit still applies; retries never extend it.
The ordinary retry hash covers the silo, root, computer, generation, conversation, turn and
thread from verified credentials, plus the exact forwarded body's hash. It never
uses caller-selected retry headers. Only an open, unadmitted call without send,
effect or security evidence can be reused. Its complete call binding and amount
must match, including tariff, payer and context hash. Recovery keeps its original
request id and allow decision on `decision-<requestId>`, saving that decision there
if missing. Admission checks the saved body hash. Other states refuse without
sending the call again. Non-root calls keep their existing behaviour.
Root totals count those calls over their whole lifetime, across budget periods.
When recorded usage reaches the root allowance, the actor refuses the next paid
call. An applicable scope stop can record `ceiling_stop` with the budget stop ID.
Earlier `allowance_exhausted` and `budget_reservation_exceeded` records remain
readable. Crossing a spending limit no longer generates a security alert.
`requester_stop`, `turn_ended`, `access_revoked` and `routine_stop` each carry sourceSubject,
sourcePosition and sourceEventId. The actor reads exactly that event before queueing,
then checks its silo and the saved root binding before appending. Requester evidence
is a member `agent.turn_stop_requested`, never the budget form. Turn-end evidence
is a matching chat `computer.turn_closed`, `agent.turn_completed` or `agent.turn_failed`.
Access-loss evidence is requester removal or close on the root's participation stream,
or removal on the requester's member stream. Parent changes are not accepted.
A system `routine.run_stop_requested` with source `approval` requires an exact saved
`cause: { eventId, position }`. The reason is `approval_denied` or `approval_expired`.
Verify the original 15-minute request, owner decision or saved expiry time, trusted
routine preparation, frozen people and allocated turn before cleanup. Clock passage
alone is not evidence. This records no approval decision and enables no firing.
A system Stop with source `delivery` and reason `start_unconfirmed` or
`credential_changed` names the original activation admission in `cause`. The saved
admission must precede the Stop and match the occupied occurrence and sender attempt.
The first reason records uncertain delivery. The second records that custody changed
after send authorisation. Neither claims termination or releases the occupied run,
allowance or unresolved calls.

An internal admin safety pause saves `routine.paused` with source `admin`, reason
`admin_requested`, the actual actor and occupied `affectedRun`. Metadata access, current
Owner/Admin membership and applied IAM receipts are required independently of owner manage.
Cleanup checks that actor’s saved member and ownership authority before the pause; later
demotion cannot prevent Stop. No definition, payer or private chat permission changes.

Routine evidence is a saved `routine.run_stop_requested`, or an owner `routine.paused` or
`routine.retired` naming the occupied run in `affectedRun`. Lifecycle evidence checks the
current owner and preceding definition, schedule and control revisions. A system
`routine.paused` with source `access`, reason `owner_removed` and strict
`cause: { eventId, position }` is also accepted. Verify the exact saved `member.removed`
for the frozen owner and membership admission, after the occupied occurrence and any
activation admission, before the pause. Changed owner or revisions refuse. Routine history
loads before the small member stream. Saving this one prohibition needs no IAM or spend
rights; budget Stop and bridge interruption remain separate operations. The actor folds history through
that source within its separate ten-second read deadline, before queueing. The saved due
must match the Stop's occurrence, routine root, input, turn and revisions. Its frozen owner,
assistant, payer, conversation and turn must match the allocated budget root. The routine
root reference differs from the allocated budget root id. Owner, admin and system pause sources use
`routine_stop`; later valid evidence cannot replace the first reason or source.
An access pause may also use reason `assistant_inactive`. Its exact saved
`assistant.settings_changed` must set `active: false` for the occupied run’s assistant
in the same silo, after due and admission and before the pause. Changed occurrence or
revisions refuse. The internal command checks only that assistant’s position before its
conditional append, within two seconds. Later reactivation cannot erase accepted evidence
or prevent Stop cleanup. No subscription or automatic execution is added.
The first stop stays permanent and refunds nothing. Dispatch checks follow separately.
Explicitly enabled internal cleanup applies these saved routine records to an existing
allocation. The connected bridge polls verified routine Stop/Pause/Retire records and
interrupts only the accepted private turn on the bound computer generation. Sent frames
and reply-clearance receipts do not prove termination. There is no route or subscribed
lifecycle reaction; execution remains disabled.

The Phase 2 model actor records the global monthly `ceilingCents` and
`dailyCeilingCents` together. Reservations include `modelCall`: model, pinned
price-table id, computer, assistant, requester, conversation, thread and turn,
and a digest of the checked IAM context. Gateway observations add integer
`inputTokens`, `outputTokens` and optional `cachedInputTokens` / `cacheWriteTokens`
under `usage`. Total reported input selects the pricing tier.
`budget.settled.settledCents` rounds a receipt up to a whole euro cent.
For a charged model call, `budget.settled.usage` preserves the token counts
and price table ID from the chosen observation. Replay uses the reserved model
and tariff to check the charge and sum exact costs before rounding for display.
Settlements without usage, including older receipts and manual resolutions,
keep their recorded whole cents. The catalogue is fixed in code.
The configuration includes the eleven allowed models, price table and explicit task routing are pinned source
configuration (owner decision, 2 October 2026). Nano and mini are refused; chat
turns use 6.1 Sol, demanding tasks Astra, and scoped automations Luna. The server
binds the task kind and routed model into the signed turn grant;
admission refuses a different request model before any reservation or provider
access. Historical reservations retain their recorded tariff id when replayed.
Retired nano and mini price rows settle pending usage at their original tariff;
unknown models or tariffs produce `effect.uncertain` with reason `unknown_tariff`,
stay open for review and allow later usage processing to continue.

The actor is elected with a PostgreSQL session advisory lease, used only for
process leadership. It reads the budget stream once and serialises commands in
memory. A `budget.period_started` append on leadership acquisition fences the
previous writer; a failed conditional append disables that actor. This event
never clears call records. The original call time determines the UTC day and month
even when a receipt arrives late. A confirmed provider rejection without usage
costs zero. A missing report produces `effect.uncertain` after three minutes.
A later report of uncertainty can reopen a zero-cost result for review with
`outcome: unknown`. Neither case ties up money. A receipt can close the review.
If the audit or final authority fence rejects before a permit is returned, the
actor instead appends `budget.settled` with `settledCents: 0` and
`outcome: not_dispatched`. This releases the reservation without an effect;
expiry and replay preserve that settlement. New reservations carry `dispatchGate: 1`.
Model, MCP and memory sends and provider checks use one `budget.call_dispatch_admitted` command in
that same actor queue. It binds the trusted call id, body hash, decision or provider
request reference, reservation when priced, and the recorded turn, requester,
payer, assistant and computer generation. Optional `rootId` names the call's root,
or the verified turn's root for zero-cost MCP and memory calls. Model grants look
up the root from the verified conversation and turn, including managed model grants.
The actor checks permanent root Stop after refreshing access in its serial queue.
A proven unsent call closes at zero. Admitted calls await actual usage.
Only paid sends check for spending exhaustion. Free provider reachability and
reviewed zero-cost MCP calls retain access and administrative checks. MCP still requires its
conditional tool-rule admission after budget admission; both must pass before sending.
Managed model calls remain disabled.

The successful conditional append is the send boundary. The pinned gateway has
no send retry policy. Only the first successful admission returns permission;
a duplicate or lost reply cannot return it again. An admitted call may reach the
provider after a later stop. Close an unsent call only with evidence that no
dispatch took place. If a send is possible, expiry records `budget.reservation_expired`.
It prevents a later dispatch even if the clock moves backwards. Later usage can
still settle the original call.
`settle-budget` retries a recorded
observation or operator resolution through the decision process; duplicate settlement is a no-op.
It also records uncertainty for outstanding reservations of a lost computer.
`effect.resolved` binds `permitId`, `reservationId`, `resolvedBy`, `outcome`,
`settledCents` and evidence. Evidence is an opaque receipt reference and SHA-256
hash, with either a provider-receipt integer amount or a dispatch record proving
non-dispatch. The Owner/Admin attests the evidence; it is not an automatic provider
verification. No raw response, conversation content or credential is included.
Insufficient evidence cannot close a review. Conflicting observations keep
the largest charge once and mark the result unknown. A status read sends no
external action.
Native gateway fields are derived from the final streamed usage, including cache
reads/writes. Streamed replies are never parsed as one JSON document. Missing or
malformed usage and transport failures record uncertainty. Gateway log timestamps
are ignored: agentgateway 1.5 drops leading fractional zeros, so ambiguous or
malformed values determine neither budget periods nor ordering. Reservation event
time owns attribution, and stream sequence owns causal order.
The budget projection can be rebuilt with reactions disabled. Cap refusals append
`budget.exhausted` with every binding reason in one record. Active scope stops
remain in force across actor recovery until their relevant ceiling or UTC period changes. P3-1 records every admission separately as `decision.recorded`.
Legacy model refusals used `security.alert_raised` with an optional `decision` record:
verified requester/assistant ids when available and a context digest, never tokens.

P3-13 extends `budget.ceiling_set` in the same stream: `scope: global`
holds the monthly `ceilingCents`, optional `dailyCeilingCents` and optional
`defaultPayingGroupId`; `paying_group` and `assistant` name `scopeId` and a
monthly `ceilingCents`. All amounts are safe integer EUR cents. A zero ceiling
blocks spending; an absent scoped ceiling adds no limit. Changing a ceiling
never erases usage or pending calls. Global defaults remain 20,000
monthly and 2,000 daily cents. Installation explicitly configures its personal
paying group; there is no silo-id fallback.

Before a new admin ceiling command appends, the models process checks the chosen
group or shared assistant and any newly selected default payer against their saved
events. Personal, inactive or retired assistants and unknown or foreign groups
refuse without an append or a replacement choice. These histories load before the
short write access check, which watches their exact streams for later changes.
The current saved `installation-default` payer needs no team record when saving
the global default or its own paying-group ceiling. Other payers need a real group.
An exact saved retry checks current caller access and returns its original receipt
before validating the old choice again. These checks add no event types or fields;
the `budget.ceiling_set` registry entry and replay contract remain unchanged.

`conversation.created` may hold an explicitly selected shared `payingGroupId`.
Its assistant-session variant may carry strict `routinePreparation`: `routineId`,
`occurrenceId`, `claimId`, positive integer `claimPosition` and `workerId`.
Only the internal routine preparation append supplies this binding, after checking the
claim and current worker ownership. Recovery requires an exact match and creation after
that claim. Ordinary chats remain readable but cannot become routine preparations.
The field starts no work and changes no subscriptions.
At work admission, the server binds that group, or the installation's configured
default for personal work, into `computer.turn_started.payingGroupId`. Retries
keep the admitted value; descendants must carry the inherited value. Missing
shared attribution refuses admission. Every model call reads the admitted turn,
never a client-supplied group. One settlement counts towards all applicable
limits for the organisation, paying group, assistant and run.
The outer reservation group also restores legacy nested calls during replay.
Late settlement retains the original reservation timestamp, group and tariff.

In private chat tests the server can save an optional `chatGptPlanRef` on
`message.posted`. This digest ties one message to the member's consent and model.
The server keeps it on `computer.turn_started` and `computer.turn_closed`. Models
checks that the message and start agree before dispatch. A personal turn keeps
its paying group for administrative stops and cannot obtain a paid model permit.
The reference contains no account details or credentials. Older messages and
the installed composer continue to use organisation billing.

`budget.period_started.periodStart` is the first day of the UTC month at 00:00.
The elected actor records rollover on its existing timer and fences old leaders
on acquisition. Reads and reservations derive periods from UTC timestamps, so
reset is exact even while the timer is catching up. On the next paid attempt
after reaching a limit, `budget.exhausted` records the relevant limits with
reason `limit_reached`, the UTC period, configuration id and settled cents.
Reserved and attempted amounts are zero. Replay preserves older estimate-based
refusals for those turns while letting fresh work use the remaining budget. Optional
`work` names the refused conversation and turn. A refusal under an existing stop
instead saves `{ stopId, work }` in one conditional append on the same budget stream.
It names the stop already hit and saves the refused identity before returning.
It creates no new stop and reads no history. Repeated refusals of saved identities
append nothing. Replay requires the referenced stop to appear earlier in the stream.
The source event id/position
identifies the stop. Legacy global stops cover both periods conservatively.

The TypeScript budget fold keeps scope stops and known stopped work. A zero or
binding lowered ceiling derives its prohibition immediately from the one
`budget.ceiling_set` append. A changed relevant ceiling or UTC reset permits new
checked work; settlement and unrelated edits clear no stop. Previously stopped
work stays stopped. Spending alone does not cancel concurrent replies.
The final gateway check also refuses a paid call if another receipt reached
the limit between the first decision and dispatch.

`mcp.server_discovered.tools[].costCents` may be explicitly zero for a reviewed
non-metered tool such as [the demo quote reader](../../tests/fixtures/demo-mcp/src/tools.ts). An allowed
tool with no declared cost is refused as `unknown_cost`. Discovery hints alone
never establish price or access. Hosted provider tools with unknown prices
remain disabled.
Remote discovery copies cost and approval details from the tool definition’s
`_meta['io.opencrane/costCents']` and `_meta['io.opencrane/review']`, using the
existing discovered-tool validators. Missing declarations stay absent. Malformed
ones exclude only that tool with `invalid_tool_cost` or `invalid_tool_review`.
The original definition and its digest remain unchanged. Successful credential-free
remote discovery saves `installed-<serverId>` as its connection reference and `none`
as its account mode. HTTP 401/403 still requires a connection.

### Memory

Version-1 `memory.written` records the derived scope identity, initial revision, kind, pin,
expiry, typed sources and unique same-scope dependencies with ciphertext and a revision key reference.
Governed personal remember records an agent principal bound to the requester and links
the conversation, turn and decision request. Its dependencies need signed recalled references.
Append checks that the key reference is derived from the recorded memory revision identity.
The [memory design](../specs/phase-4/p4-12-memory.md) defines the limits and later work.
Unversioned events still parse for replay; unknown ownership stays quarantined.
Encrypted revision storage and the current memory projection are available internally.
The offline operator rebuild reads existing revision keys before each database transaction.
It never creates or deletes keys or runs reactions. Public access is not implemented yet.

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `memory.maintenance_recorded` | Native nightly scheduler or server preflight | Payload-free scope night history with a random public reference and scope kind on new receipts; `no_changes` reviews exact input revisions and a content position; `refused` records a safe reason; `prepared` names one checked root, model and provider | `dream-memory` checks only an original nightly intent; prepared records do not dispatch or charge |
| `memory.maintenance_bound` | Authenticated consenting member | Current memory maintenance binding | Native scheduling records intent only; no dispatch or spending |
| `memory.written` | OpenCrane memory MCP (remember) | Postgres memory projection for that scope | mark that scope for nightly dreaming |
| `memory.corrected` | Person-scope HTTP correction; governed personal memory MCP; nightly dreaming job (planned) | Publishes the new revision and hides superseded content and dependent facts | `cleanup-memory` destroys superseded and dependent keys and verifies search removal |
| `memory.forgotten` | Authorised person, group and assistant-notes HTTP forget commands; governed personal memory MCP | Postgres memory projection hides the fact and all dependent facts | `cleanup-memory` destroys revision and candidate keys in all three scopes and verifies search removal |
| `memory.cleanup_recorded` | Configured cleanup worker after verified deletion or exhausted retries | Memory projection checks the fixed `completed` or `unavailable` outcome without changing fact rows; scope history retains both | — |
| `memory.consolidated` | Reserved for later use; not emitted by MVP dreaming | Postgres memory projection for that scope | — |
| `scope.promotion_requested` / `scope.promoted` | person / approver | scopes | OpenFGA viewer tuples; copy to the target dataset |

For the MVP, `memory.*` events in NATS JetStream are the truth; the Postgres memory projection holds facts per scope and uses full-text search. Replay applies recorded changes without model calls. Scopes are person, assistant notes and flat group only, with no organisation or department memory. Any group member may write group memory without approval. Each member works in their own thread or sub-agent of the group assistant, with personal memory plus group memory; preferences stay personal and shared knowledge goes to the group.

Codex reaches the OpenCrane memory MCP through the local forwarding proxy and agentgateway. `ext_authz` passes allowed scopes from IAM context (assistant grants ∩ requester rights); per-thread turn tokens keep each member's personal memory out of other threads. Memory is never written to the shared computer's disk. Preferences and pinned facts enter the thread's instructions at turn start with a size cap; the rest is fetched with `recall`.

Version-1 corrections carry the full encrypted replacement and retained sources/dependencies,
`expectedRevision`, next `revision`, matching `supersedes` memory/revision and fixed `reason`.
The projection hides superseded revisions and their transitive dependent facts before
opening any text. Cleanup deletes their keys while retaining the current replacement
and its candidate key. The existing completion, exhaustion and recovery rules apply.
Legacy corrections still parse but stop replay. Personal HTTP correction uses this registered event.
Group and notes correction emitters remain planned. Native memory admission remains disabled.

Version-1 forgotten data records scope identity, memory id, expected revision and the
next tombstone revision. It contains no text, ciphertext or key. The projection reads
metadata through a fixed event position before decrypting any memory. It follows all
saved dependency links in TypeScript, removes affected search text and vectors in one
transaction, and never restores a hidden identity from a later write. Legacy tombstones
still parse, but stop projection replay because their ownership is unknown.
The configured dispatcher destroys person, group and assistant-notes revision keys,
next-revision candidates and pending copies. It records completion only after checking deletion markers and caught-up
search removal. A failed append or verification leaves cleanup pending. Exhausted retries
save one `unavailable` record with the fixed `retry_exhausted` code. The original failed
job stays available for operator replay, which may later record `completed`. The dispatcher
scans saved events in chunks through its checkpoint before starting workers and restores
missing cleanup jobs for all three scopes after job-table loss. Completion, not a read table, decides
whether work is finished. The reaction uses no model calls. HTTP forget and status require
current rights for the target scope.

Nightly dreaming currently records one blocked or missed intent per dirty scope and UTC night. The native pg-boss clock triggers at 02:00 UTC, with a 15-minute start window. Restart records only the latest missed night; facts stay dirty. Computer dispatch and spending remain disabled. Later work will run per scope through the gateway with a budget. It merges duplicates, flags contradictions and expires stale facts through `memory.corrected`; it never crosses scopes. `memory.consolidated` and the existing scope-promotion rows are retained for contract compatibility, with no MVP emitters or promotion reactions enabled. The stream table's older scope description includes these deferred operations. Sharing data across groups is a later design topic.

Cognee is deferred until after the MVP; it may become another projection fed by replaying the same memory events plus document ingestion, without changing the agent's tools.

### Routines and delegation

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `routine.created` / `routine.updated` / `routine.paused` / `routine.resumed` / `routine.retired` / `routine.reassigned` | server for checked actor | routine facts | `update-openfga` applies creation, reassignment and retirement permissions and receipts; the models process applies verified owner Pause/Retire, admin safety pause or system owner-removal or assistant-deactivation pause evidence to the occupied run’s existing budget root, then checks closure before finish; the connected bridge polls verified prohibitions to interrupt the accepted private turn; no execution |
| `routine.due` | server system | frozen occurrence facts (pure fold only) | none; no input or root is started |
| `routine.occurrence_skipped` / `routine.occurrences_missed` | server system | saved cursor/next facts | none |
| `routine.run_activation_admitted` | internal server conditional command | saved exact admission and sender attempt | none; receipt only, execution remains disabled |
| `routine.run_send_authorised` | internal server conditional command | saved authority for one prepared turn send, the checked OAuth configuration digest and the authorised Kubernetes custody record version | none; the sender checks the custody record version again before use, and the receipt alone never proves delivery |
| `routine.run_send_release_authorised` | internal server conditional command after the final custody read | saved final access check for the prepared turn, including the same configuration digest and custody record version | none; only the live sender that saved this event can release the turn |
| `routine.run_finished` | server system | saved run facts | none; records grant no authority |
| `routine.run_stop_requested` | internal server command for the current owner, verified approval termination or unconfirmed delivery | saved Stop intent | none subscribed; the models process applies verified evidence to an existing budget root and checks saved native closure before calling finish; the connected bridge polls verified intent to interrupt the accepted private turn; execution remains disabled |
| `delegation.started` / `delegation.completed` | server; legacy computer records are replay-only | delegations and computer-root read indexes | no effect reaction; shared native starts retain the admission’s `sharingClass`; native execution remains disabled |

The activation command requires an existing checked allocation. Its `admission` reference
names the exact `budget.root_allowance_set` event and position. That record's root id and
preparation digest bind the owner admission, payer, saved input, provider choice, model,
tariff, computer and thread generation. The activation's `rootId` retains the due record's
routine root reference; the referenced allocation supplies the budget actor's root id.
The deterministic activation id permits one saved `senderAttemptId`. Recovery compares the
whole record and returns only its receipt. It neither allocates again nor grants another
sender. Access, Stop, current preparation and `startBy` are checked before publication and
receipt return. No production caller, wake, send or Ask bypass is enabled.

Routine version 1 stores full plaintext instructions, one member owner, a team assistant,
its fixed payer, explicit company connection/profile/account and daily/weekly schedule.
Definition, schedule and control revisions bind later records. Due records freeze the request
and occurrence/root/input ids. Skip and missed records carry local slots or a compact range.
Run admission, Stop and completion name the saved run; completion records terminal evidence.
Modern envelopes require the matching routine stream, server source, bound actor and command id.
Exact unversioned cron and firedAt-only records remain replay-only. Mixed formats refuse.
Legacy folds keep Needs migration with no definition, run or execution authority.
Migration requires a full paused modern update. The pure fold starts no work, even for modern dues.
Live grant, identity and budget checks and all execution paths remain unimplemented.
The [accepted design](../specs/phase-4/p4-24-routines.md) describes the later steps.

Delegation version 1 names one root, computer generation, requester and payer. It
records parent/child turns and threads, the native spawn item, content class,
narrowed model/tool/resource/operation/destination scopes and connection/profile
references. `computerAdmission` identifies the computer start event and global position.
Outcomes are `completed`, `failed` or `cancelled`, with terminal evidence and an optional
saved result reference. The first outcome stays fixed on replay, including after late success.
Version-1 delegation envelopes require the server system principal/source and matching subject.
Exact legacy computer-pair and success/failure records remain readable and grant no authority.
Mixed formats refuse. These schemas do not prove ancestry or grant execution access.

Computer start/close records have a separate `task: native_descendant` format with
the same root and ancestry fields. Native closure also accepts cancellation.
The delegation projection indexes these records by silo, assistant, generation and root.
The auth computer summary ignores them, token issuance refuses them, and model admission
refuses them before any hold. Budget replay keeps its existing cents; delegation events
allocate no allowance and reserve or spend nothing. See the
[accepted delegation design](../specs/phase-4/p4-11-delegation.md).

### Security

| Event | Emitted by | Projections | Reactions |
| --- | --- | --- | --- |
| `security.alert_raised` | any reaction | alerts | notify admins |

### Company model providers

| Event | Trigger | Projection | Reaction |
| --- | --- | --- | --- |
| `provider.created` | Owner/Admin command | provider metadata and OpenFGA silo relation | No key, model call or grant. |
| `provider.key_saved` | Owner/Admin command after secret custody | provider metadata | Invalidate current reachability/model evidence; never a grant. |
| `provider.models_selected` | Owner/Admin command | provider metadata | Registry selection only; grants belong to P4-22. |
| `provider.model_binding_set` | Owner/Admin command | provider metadata and model bindings | Record one assistant or silo default choice or pause. No key rotation, grant or ordinary call. The default reaction records the first verified connection once the chat model is enabled. |
| `provider.managed_calls_drain_set` | Owner/Admin drain command | provider metadata | Stop new model turns while running turns keep their old path. Cancellation is another event. Neither action switches on managed calls or changes spending. |
| `provider.managed_calls_enabled` | Owner/Admin switch-on command after a checked drain | provider metadata | Record managed-call mode on `budget-<silo>` after checking the active drain, explicit default, active provider choices, ended legacy turns and saved spending records. Refuse while any hold or admitted send lacks settlement or release, including after computer loss or turn closure. Refuse uncertain settlements too. One conditional append requires the captured global position to remain unchanged. Advancing the budget stream stops an old writer from saving another hold; later settlement writes can pass only the switch-on marker. Switch-on ends draining. New turns require an own or silo default choice. Refuse old passes before holding money. Ordinary chat remains refused until the managed gateway in PR 5. |
| `provider.retired` | Owner/Admin retirement command after an exact dependency review | provider metadata and model bindings | Record the connection's retired state and each reviewed old binding and explicit replacement or pause. New model decisions and dispatches refuse the saved event; admitted calls and check results can finish. The retirement command remains closed until its full recheck and conditional append are built. |
| `provider.verification_requested` | Owner/Admin command | provider metadata | Explicit live check only; no replay dispatch. |
| `provider.verification_dispatched` | authenticated gateway admission | provider metadata | Consume one check, with existing budget reservation for paid tests. |
| `provider.verification_recorded` | live verification reaction or explicit skip | provider metadata | Dated original-attempt outcome, including late results. No dispatch means unknown and zero-cost release; never raw responses or credentials. |

Provider-bound `computer.turn_started` and `computer.turn_closed` records keep
`providerId`, positive `bindingSequence` and `model` together. The position names
the binding event, not the provider configuration revision. Repeating or closing a
turn keeps its original choice. `budget.reserved.modelCall` accepts the optional
provider/position pair. Old records without these fields retain their old meaning
and settle at their recorded model, tariff and payer.

The turn pass signs the provider and binding position. A provider-bound model pass
is refused on the deployment-key gateway before money is held. The switch-on command
enables saved binding selection at turn admission.
Managed provider dispatch remains unavailable until PR 5.

## Named handler subscriptions

These queue names and subscriptions are checked against `libs/events` by
`check:events`. A host enables a handler explicitly. `update-members` can
wrap the members projection; [authz](../../libs/authz/README.md) implements
`update-openfga` for routine, provider, member, assistant, conversation, team and resource-grant
events. Watching a ready computer and taking a screenshot use the same access
check as reading the chat. Taking control has its own permission check.

| Handler | Subscribed events |
| --- | --- |
| `check-hosted-image` | `mcp.server_registered`, `mcp.image_check_requested` |
| `prepare-gateway-configuration` | `mcp.server_published` |
| `stop-mcp-instance` | `mcp.instance_stop_requested` |
| `cleanup-departure` | `member.removed` |
| `cleanup-connection` | `connection.revoked`, `connection.refreshed` |
| `cleanup-memory` | `memory.forgotten`, `memory.corrected` |
| `dream-memory` | `memory.maintenance_recorded` |
| `stop-budget-turns` | `budget.ceiling_set`, `budget.exhausted` |
| `settle-budget` | `effect.observed`, `effect.resolved`, `computer.lost` |
| `update-members` | `member.invited`, `member.joined`, `silo.owner_bootstrapped`, `member.role_changed`, `member.removed`, `member.ownership_confirmed`, `ownership.seeded`, `ownership.transferred`, `ownership.stepped_down` |
| `update-openfga` | `routine.created`, `routine.reassigned`, `routine.retired`, `provider.created`, `member.joined`, `silo.owner_bootstrapped`, `member.role_changed`, `member.removed`, `member.ownership_confirmed`, `ownership.seeded`, `ownership.transferred`, `ownership.stepped_down`, `team.created`, `team.member_added`, `team.member_removed`, `assistant.created`, `conversation.created`, `participant.added`, `participant.removed`, `grant.given`, `grant.revoked` |
| `confirm-ownership` | `ownership.transferred` |
| `seed-ownership` | `silo.owner_bootstrapped` |
| `seed-provider-default` | `provider.verification_recorded`, `provider.models_selected` |
| `seed-model-grants` | `member.joined`, `silo.owner_bootstrapped`, `assistant.created`, `onboarding.completed` |
| `prepare-personal-key` | `member.joined`, `silo.owner_bootstrapped` |
| `complete-welcome` | `onboarding.welcome_answer_recorded` |
| `create-assistant` | `member.joined`, `silo.owner_bootstrapped` |
| `claim-computer` | `assistant.created`, `computer.lost` |

## Rebuilding content

1. **Deploy the new projection code.** It writes to shadow tables with its own checkpoint.
2. **Replay from the beginning** in order per stream. Reactions stay off.
3. **When the shadow catches up to live, switch reads over** and drop the old tables.

The same procedure recovers from a corrupted projection, adds a new read model, or restores a silo from event-store backups. **Content tables never need their own backup to be correct**; they are backed up only to shorten restore time.

### P3-1 tool policy bindings

`mcp.server_discovered` may carry an installed `connectionId`, explicit `accountMode` (`none`, `personal`, `company`) and a bounded tool list with `name`, schema
`revision`, `reviewed` and optional `readOnly`/`destructive` hints. Legacy discovery
remains replayable but grants no execution. Duplicate names fail closed. Discovery
never marks tools reviewed and resets modes to Block; hints only suggest a choice. Drift/unpublish/rejection
quarantines execution. A new publication cannot restore a changed tool's old mode.

Dated snapshots must contain every accepted tool definition. The back end recalculates
its tool revisions and catalogue digest from these definitions before keeping a review
choice or renewing a check. Tool counts, names and copied annotation flags must match.
MCP event subjects must name the same server as their data. Policy replay also checks
the silo. `policyRevision` is derived from saved event positions, never an input field.
An incomplete old list needs a complete discovery before it can authorise a call.

Discovery may also carry `rejectedTools`: up to 1,000 excluded declarations with
an optional safe `name`, a definition `revision` digest and a fixed `reason` code.
These entries carry no definition or policy and are excluded from `toolCount`
and `schemaDigest`. They remain available in event-backed discovery status for
review; legacy events without this field remain readable. See the
[discovery validation contract](../../apps/server/README.robot.md#remote-mcp-registration-p3-3).

`mcp.server_reviewed` names the exact catalogue digest, connection and account mode.
It can name the read-only `identityTool` used to verify personal keys.
Each tool choice names its definition revision, mode and `reviewDigest`. That digest
covers the saved zero-cost declaration and safe approval details. Allow/Ask requires
explicit `costCents: 0` and approval details, including for read-only tools. The command accepts the
current `policyRevision` as a check, rather than letting the caller choose a new revision.
Discovery never marks review. Review does not grant access or publish a server.
Restrictions take effect immediately. A wider mode withdraws publication until a later
publication command. Replay applies the same rules.

`mcp.tool_mode_set` adds `connectionId` and `toolRevision`; both must match the
current reviewed tool for execution. Legacy name-only events remain readable but
do not grant execution. Commands check live Owner/Admin and event membership,
require the current stream sequence and conditionally append once to `mcp-<server>`.
The catalogue stores the same TypeScript-folded policy and rebuilds it by replay.

`assistant.settings_changed` accepts `active` and the `active` changed field.
An explicit inactive assistant cannot dispatch; later activation restores eligibility
only after all current checks pass. Existing events retain their meaning.

`computer.turn_started` and the nested `budget.reserved.modelCall` may carry
`payingGroupId`. Team work requires this explicit turn binding; personal work
uses the installation default. Group ceilings remain P3-13 work.

Grant commands use `grantStream(resourceType, resourceId)` from `libs/authz`: the
suffix is base64url of the UTF-8 JSON pair `[resourceType, resourceId]`. Every grant
and revocation for that resource uses the same stream, across all grantees. The
OpenFGA reaction rejects other subjects, so the existing per-stream worker order
prevents a delayed grant from overtaking revocation. Event receipts make later
redelivery harmless; chronological replay produces the same denied state.

### Permission-scoped audit (P3-19)

Audit replay stores each allowed event's time, safe actor kind and a digest of
its command id. A person id requires a human envelope principal matching the
event's checked command field. System and mismatched principals never become
people. The read table indexes UTC time, event family, actor id and outcome.
Organisation history returns up to 20 anchors by default, each with at most 20
related records. An access-checked detail read pages the remaining records by
event position. Rebuild fills older rows and starts no reactions.

`decision.recorded` is admission, not an observed outcome. Model reservations carry
`modelCall.requestId`; the decision maps that request to its permit. Settlement and
observations join by permit. The optional envelope `correlation.request` lets
forthcoming approvals, credential releases, MCP publication/drift, egress and
computer takeover share the request/conversation/turn; approval lifecycle events
may instead join by `approvalId`. Computer-wide evidence may carry only the
conversation/turn pair: audit reads fetch that indexed pair and associate records
without another request/permit, refusing a mismatched requester. Owning feature tickets emit those records and add
integration assertions. P3-19's forthcoming-family records are typed fixtures only.

`gateway.observation_recorded` retains only a server-issued UUID, a bounded
outcome and a reason code. The decision returns its request id on authenticated
refusals; gateway evidence retains that id through ingestion and replay. JWT
failures receive a fresh gateway id per failure, ignoring caller correlation
headers. JWT failure before ext_authz asserts no requester,
conversation or turn. Safe JSONL evidence survives an event-store outage for later
ingest. No raw gateway log, timestamp, token, body or argument enters that file.
The gateway's fractional timestamp defect is ignored: ids join records and event
positions show append order, without claiming causal order between streams.

Confirmed `egress.observed` success or error determines the permitted egress
summary, just as `effect.observed` does for a model call. An admission refused after
its dispatch was saved records error without relay fields, because no listener
was registered. Missing observations
remain unknown. New relay close receipts always use unknown or error, never success:
a socket byte count cannot prove remote processing. The optional modern shape has
`observationId` and `relay`: exact host/port, checked address or null, permit id,
reason, byte counts and registered/connected/closed times in integer milliseconds.
Reasons are finished, failed, refused, expired, revoked and unavailable.
The id is SHA-256 of JSON `[silo, permitId, "tunnel-close"]`, chosen before registration.
The event and command ids match it on `egress-<requestId>`, from system/models.
The reaction retains at most 4 KiB of safe JSONL per relay before its conditional
append. Files contain no tunnel data or credentials. Identical retries read the
original event; conflicting records are refused. The audit projection rebuilds the
receipt id and outcome without running the reaction or opening a relay. Rich receipt
reads, automatic retry scheduling and startup reconciliation remain later work.

The budget reaction raises one `security.alert_raised` for an unmatched model
observation, including a reservation without an allowing decision. Missing usage
keeps the reservation and outcome uncertain. Projection replay dispatches nothing,
releases no credential and settles no money. See the
[audit read contract](../../apps/server/README.robot.md#permission-scoped-audit-p3-19).

If the actual model cost exceeds its reservation, settlement retains the full
charge and raises one `security.alert_raised` per permit with reason
`budget_reservation_exceeded`. Its optional `overrun` record names `model`,
`reservedCents` and `settledCents`; envelope `correlation.permit` binds the alert.
The actual charge counts against every applicable ceiling on later admission,
including after actor recovery. Retrying settlement after an alert outage repairs
the alert without charging twice.

### Remote discovery evidence (P3-3)

Remote registration uses one source-derived server stream and stable `chg_` reference.
Its install reaction appends exactly one terminal discovery or rejection event;
projection replay never dispatches requests. Discovery stores the complete
`discoverResult` as immutable JSON text, immutable `tools[].definition` JSON text and SHA-256 `revision`
for each definition. Definitions use `lossless-json-v1` (sorted keys, preserved
number text). `schemaDigest` hashes the sorted name/revision inventory. The event
admits up to 1,000 tools; old events without definitions remain readable.
Every newly discovered tool is unreviewed and blocked. Discovery does not create
an installed connection, publish a route or grant access. Rejection reason
`connection_required` projects Needs input, awaiting P3-9's scoped validation
connection; other rejection reasons project Failed.

### Hosted startup credential review

Hosted `mcp.server_registered` data may include a `credentialContract`. It records
requirements and review references, never credential values. Supported startup
contracts use `credentialMode: startup_short_lived`, memory IPC delivery, enforced
upstream expiry and identity binding, and renewable material. A `startup_capability`
is a separate renewable capability with at most 30 seconds of validity; a
`per_call_lease` cannot supply it. OAuth access material has at most 600 seconds
remaining. Refresh tokens and lasting raw bearers never enter the process.

The review names the image, launcher, dependency, configuration and upstream-binding
SHA-256 digests and an opaque `evidence:` reference. The image digest must match the
registered locator. These fields permit review; their presence alone is not proof
of qualification. A later qualification harness must exercise expiry, renewal,
restart and persistence failures before any hosted startup becomes callable.

The install worker records `mcp.server_rejected` with
`lasting_startup_secret_required` for lasting, environment-only or raw-bearer
requirements, and `startup_contract_unverified` for missing or incompatible evidence.
New hosted installs without a contract remain closed. Compatible startup contracts
stay pending review. Hosted per-call contracts remain for the separate hosted installer.
The tool policy blocks publication for declared startup contracts and saved startup
refusals. Existing per-call connections, including reviewed memory registrations
without a startup contract, keep their existing publication and access checks.
No startup process, credential release, Connect flow or ordinary startup tool call
is enabled by this contract.

Publication intents include commandId, expectedSequence, reviewRevision and a server-derived
fragmentDigest. They leave the legacy published flag false and keep policyRevision unchanged.
The generation stream saves one record per changeRef. Conditional appends order competing
changes; preparation rereads after conflicts. Each member names one exact reviewed entry,
its original change and its source position. Later source events make the record stale.
These are preparation inputs; the full route renderer and fixed model/memory routes remain
for the next part. No worker prepares records on replay, and no record establishes Ready.

Budget turn stops use `reason: budget` and `stopId`, referring to the saved budget
record. They contain no spending amounts or payer ids. Member stops retain their
original `requestedBy` shape. The dispatcher waits for the conversations projection
to reach the source position, then checks exact histories and conditionally appends
one stop per unfinished affected turn. Projection replay never runs this reaction.

Hosted registration can include `installation` with attemptId 1, one platform
(`linux/amd64` or `linux/arm64`) and a public upstream host/port. This complete
request declares a credential-free installation and cannot include credentialContract.
It remains checking without discovery, rejection or network contact. The event time
records when it queued. No image check receipt or admission is implied. Registration
uses the original commandId, a serverId derived from silo and commandId, and one
conditional append. Lost replies recover that event; absence remains unknown.

A failed agent turn can include `nativeTermination: turn_completed`. The computer records
it only after a terminal native reply matches the running native turn id. The server
keeps it on the admitted chat turn's failed closure. A failed closure without this
field does not prove termination. The internal routine finisher requires this evidence;
it cannot infer process exit from a disconnected socket or a requested Stop.
