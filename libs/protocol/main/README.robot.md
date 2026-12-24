# Protocol

For people, read [README.md](README.md) first.

`egressDomainsStateSchema` returns `domains` and the saved global `sequence`.
`egressDomainsCommandSchema` checks `domains`, `expectedSequence` and `commandId`.
The shared event schemas own domain validation. An empty list means unrestricted
public domains; entries allow exact names, including separately listed subdomains.

[Audit actors](src/audit.ts) identify people, agents, the system or an
unverified source. A person needs an ID. Unverified actors cannot carry
one. The [history tests](test/audit-actor.test.ts) cover all four kinds.

`auditFilterSchema.family` accepts `members`, `tools`, `spending`, `memory` or
`routines`. It is separate from the existing single-prefix `type` filter.

`agent.command_ran` display rows accept an optional masked `preview` of at most
16,384 characters. The server sends it only after decrypting a saved view for a
current conversation member. Older rows omit it.

`accountResponseSchema` checks the reply to `GET /api/account`. Missing name
and verified email are null. It accepts the public provider label, role and
the name and membership source of up to 100 groups, as in the member directory.
A null group list means the group projection is still catching up.
It rejects member ids, group ids and grants. `assistant` uses the welcome assignment values. `next` is `survey`,
`persona` or null. The website reads the organisation name from its page.

`memberHeaderSchema` requires literal false role and removal flags.
`memberDetailSchema` accepts booleans for those flags. The directory accepts a
boolean `permissions.invite`; it does not give a Member directory access.
`memberRoleCommandSchema` checks the Member/Admin choice and member position.
`memberRoleReceiptSchema` checks the saved event reply. `memberRoleStatusSchema`
also checks the effect and separate content and IAM progress from the status GET.

[Chat replies](src/chat.ts) use `ComputerReportType` from
`@opencrane/events-conversations-reports` to check command, consent and tool rows.
`chatStateCommandSchema` strictly checks archive/read command ids and join ids.
`chatListWithWelcomeSchema` accepts a strict welcome row beside ordinary
conversation rows. The browser's Recent and Archived screen uses that full reply.
The older `chatListSchema` accepts the reply but filters welcome rows for code
that still handles only conversations.
For a list read, a 409 with `status: list_changed` tells the browser to
discard its cursors and restart once. `chatListChangedSchema` reads that
status even when the response contains other details. A different failure
does not restart the list.
The welcome has `kind: welcome`, its own id and route, a fixed title, completion
activity time, zero unread count and archive choice. It has no conversation mode,
participant or Close permission.
Archive carries a boolean and non-negative expected position. Read carries a positive
safe position and event id. Conversation list rows optionally include `joinEventId`,
`archived`, `archivePosition`, `throughPosition`, `throughEventId` and `canClose`.
Old replies still parse. The existing `chatChangeSchema` separates
append and projection status.
Visible close events keep `conversationId` and `closedBy` so the browser can show
the first closer from saved history. Their event time supplies the date.

Protocol defines shared browser/server message schemas so the two sides cannot drift
through separate declarations. It owns wire shapes, not authentication, persistence
or event business rules. Both [web](../../../apps/web/README.md) and
[server](../../../apps/server/README.md) consume it.

Command activity rows carry an optional label from the closed event list. Older rows
without it still parse; other label text is refused before the website shows it.

## Organisation overview

[Organisation overview](src/overview.ts) checks `GET /api/org/overview` for
each task and source, a string or null cursor and both menu fields. The
[overview values](src/overview-values.types.ts) name each supported priority,
source, action and status. Missing source dates fail the read. Dates supplied
as strings still need a valid time before Web can show a check as current.
A missing or invalid read flag grants no links. The menu uses `readOwn`
for routines, `read` for other destinations and ignores management flags.
[Navigation](../../../apps/web/state/navigation/organisation/organisation-pages.ts) decides
which links to show from the viewer and capabilities. The server still
checks each destination. [Reply tests](test/overview.test.ts) cover missing
menu fields, invalid cursors and unsupported task values.

## Identity

[Session checks](src/identity.ts) read two parts of the same `GET /auth/me` reply.
`sessionStatusSchema` needs only a boolean `authenticated`. It ignores
`user`, even if the name is malformed. `sessionIdentitySchema` also requires
`user`, either `null` or an object with an optional string `name`.
Both drop unknown fields. A missing sign-in flag differs from a valid
`false`. Each caller handles the HTTP result and decides how to display a name.

`siloClaimReplySchema` takes its accepted results from `SiloClaimStatus`.
`SiloClaimReason` lists the reasons the browser can explain. Other string
reasons still parse so a newer server can refuse a claim safely. Omit the
reason when none is available. Only HTTP 201 with `claimed` confirms first
ownership. The [identity tests](test/identity.test.ts) cover missing fields,
malformed sessions and unknown results.

## Welcome survey

[Entry](../agents/onboarding/README.robot.md#entry) exports
`onboardingEntrySchema` for checking the next page after sign-in.

The public entry point re-exports `savedName`, `savedWork`, `savedStyle` and
`savedTasks` with their inferred answer types from
[Onboarding](../agents/onboarding/README.robot.md). `progressSchema` checks
the surrounding reply. `SurveyAction` and `SurveyCommand` describe the browser’s
two operations. `surveyCommandSchema` checks those operations as well as
restart, revision and approval. The store uses `sessionIdentitySchema`, `surveyReceiptSchema`
and `unknownSurveyStatusSchema` for suggestions and save results.
The [survey tests](test/survey.test.ts)
check these exports. [Personal onboarding](../../agents/personal/onboarding/README.robot.md)
handles commands and saved results.

## Persona review

[Review contracts](../agents/onboarding/README.robot.md#persona-review) check
progress for review, revision IDs, the current version and the confirmations
for approval, revision and restart. [Review tests](test/persona.test.ts)
import these objects from the main package.

## Welcome chat

[Welcome contracts](../agents/onboarding/README.robot.md#welcome-chat) check the
saved question, progress, commands and receipts for starting, answering and archiving
the welcome. [Welcome tests](test/welcome.test.ts) use these exports.

## Shared assistant administration

[The shared assistant contracts](src/shared-assistants.ts) check four replies.
`sharedAssistantListSchema` accepts team assistants with lifecycle state,
computer details and availability. `sharedAssistantModelsSchema` keeps each
model ID and optional retirement flag. Both preserve extra row fields.

The member picker uses `sessionAssistantListSchema` on the same assistant list.
It checks the team, computer status, payer when present and permission to start.
It discards grants and extra fields. [SessionAssistant](src/session-assistant.types.ts)
and `SessionAssistantStatus` come from the checked fields.

`SharedAssistantCreateCommand` carries the name, owning and paying groups,
grants and original assistant and command IDs. `sharedAssistantReceiptSchema`
requires an appended result. `sharedAssistantChangeSchema` also requires the
content and permission progress. Both must be current before Web clears the
pending choice. [Public tests](test/shared-assistants.test.ts) cover both replies.

## Personal tool sign-in

`personalOAuthConsentCommandSchema`, `personalOAuthConsentSchema` and
`personalOAuthCompletionSchema` share the browser/server wire shapes. Connection
settings optionally say `authentication: oauth`; My tools can report `connected` or
`reconnect` for a previous OAuth choice that needs fresh consent. Neither flag grants
access or returns private material. An unavailable app can carry `setupRequired: true`.
The corresponding chat notice uses `setup_required`.
The [personal OAuth API](../../../docs/api/personal-oauth.md) owns their meaning.

[Personal connections](src/personal-connections.ts) also checks what the browser can
restore after a lost reply. A pending key or selection has a profile ID and a UUID
for the command. A saved sign-in has a profile UUID alone or with consent details
and an optional return conversation. [The tests](test/personal-key.test.ts)
distinguish a verified or unverified save, a selection and a status confirmation.

The chat notice uses `PersonalConnectionReason` from the needs validator.
An absent reason offers a connection. A refusal hides the app name and setup
requests direct the member to My tools without asking them to sign in.

The [profile types](src/personal-connections.types.ts) distinguish a list row
from the details used for revocation. A row must describe personal ownership
and say whether the member selected it. The detail reader keeps only safe
metadata. [Receipt tests](test/personal-profiles.test.ts) check the difference
between a saved revocation and confirmation of the exact event type.

## Saved command positions

[Append receipts](src/append-receipt.ts) require `appended` and a positive, safe integer
sequence. `chatAppendReceiptSchema` and `personalToolChoiceReceiptSchema` are the same
check. A saved position alone cannot prove that a publication has taken effect.

For uploads and screenshots, `fileUploadReceiptSchema` also checks `fileId` and
the optional `scanWarning` against the [file event](../../events/main/src/file-events.ts).
Both a new save and a retry return the original file id and stream position.
[Receipt tests](test/file-upload-receipt.test.ts) cover incomplete replies,
invalid positions and damaged warnings.

## Personal tool choices

[Assistant choices](src/personal-connections.ts) need a row for each assistant
with its ID and whether the member can start a session. A saved change reference
alone keeps the choice pending. The [receipt](test/key-assistants.test.ts)
must also have a positive revision before the browser can update the list.

[PersonalToolChoice](src/tool-permissions.types.ts) comes from the strict
`personalToolChoiceSchema` that [Events](../../events/main/src/tool-permissions.ts)
supplies. A command contains only `toolName`, `mode`, `expectedSequence` and
`commandId`. [Server](../../../apps/server/src/integrations/tool-permissions.ts)
and [Tools](../../tools/catalogue/src/policy/tool-permissions.ts) use that same
schema. The caller must supply a non-negative integer sequence and a UUID.

Tool permission rows accept Allow, Ask, Block or no saved choice. The saved-choice
receipt schema is shared by Settings and chat. Only the requester's pending
approval card includes `personalChoice`, with its server id, latest saved position
and `canAllowAlways`. That flag requires admin Allow and personal Ask. It is a
display hint; the save and dispatch commands check the current rules again.
The [approval API](../../../docs/api/approvals.md) describes the two separate commands.

## Decisions for a single tool call

[Approval pages](src/approvals.ts) pair the checked cards with the current
conversation's CSRF token. `approvalDecisionSchema` accepts just the reviewed
digest and a decision of `approved`, `rejected` or `retry`. Server checks
the requester and whether a retry is available. The [contract tests](test/approvals.test.ts)
require `status: 'appended'` for the decision. Only a lasting permission
also needs a positive sequence.

## Takeover approval cancellation

The fixed `takeover` cancellation cause is shared by event and approval reply
schemas. No new data field or event type is introduced. The saved cancellation time
supplies `endedAt`. Used approvals retain their existing evidence. The exact behaviour
is described in the [approval API](../../../docs/api/approvals.md).

## Public contract and usage

Import `@opencrane/protocol` through [src/index.ts](src/index.ts).
It re-exports `recordIdSchema` and `recordIdPattern` from `@opencrane/events`
for browser callers. Record IDs contain 1–200 ASCII letters, digits, underscores
or hyphens; other ID formats retain their own schemas.
From the repository root:

```sh
node --experimental-strip-types --input-type=module -e "import { clientMessageSchema } from '@opencrane/protocol'; console.log(clientMessageSchema.parse({type: 'hello', text: 'Hello'}))"
```

Client messages are `hello`, `validateEvent` or `subscribe`; resumed subscriptions
carry a projection generation, and every members reply carries that generation.
Server messages include hello echoes, errors, validation results and versioned members updates. See
[messages.ts](src/messages.ts), [realtime.ts](src/realtime.ts) and the
[subscription contract](../../../apps/server/README.robot.md#members-realtime-and-shutdown).
The event-validation request carries `unknown` data: the server must validate it
against the [event catalogue package](../../events/README.md) before accepting it.
`integrationsResponseSchema` defines MCP register rows and their shared state kinds;
`integrationsRefusalSchema` names the admin-only refusal without trusting cookie roles.

`chatContextSchema` includes the authorised member’s optional display name and
role (`owner`, `admin` or `member`), and personal assistant id.
For a linked account with a test provider, `chatGptTrial` offers a first test.
Only after success does `chatGptPlan` replace it. Both carry an opaque `offerId`,
`organisationLimitReached` and an optional verified email. Both accept optional
`personalModel` and `organisationModel` IDs. Their optional `usage` uses the
same [window and reset fields](#account-links-and-spending) as Account for this sign-in.
The browser includes the selected ID in `chatGptPlanOfferId` on a personal message.
Without either offer only the organisation can pay. The private grant ID and saved payer reference stay
on the server side.
Either offer can include `refusal`. A failed trial still offers only another test.
The refusal carries the private `conversationId`,
`turnId` and one reason, `usage_limit`, `rate_limited`, `usage_unavailable` or
`uncertain`. The last means the provider may have processed the request but
Models could not confirm the reply. No reason grants permission to retry or supplies a reset time.
Optional `personalChatIssue` names a current obstacle. Values are `welcome`, `provider`,
`model_access`, `spending`, `unassigned`, `read_only` and `unavailable`. A missing id
without an issue may still mean that assignment is pending. A restore marked
`read_only` also prevents sends to shared assistants.
`chat-context.ts` defines the strict `subscribe` request for `chat-context` and the
`context` reply containing this same `chatContextSchema`. The server binds the
member to the authenticated session; the request accepts no member or assistant id. The role reuses
`memberHeaderSchema`; older replies may omit it. `ChatContext` is the shared reply type. Chat feed and live reply schemas type the computer state
as ready, starting, recovering or not applicable. They may include the time of
the latest computer loss. `sessionSlug` formats the first message consistently for
the server list, rail and header. The browser derives its default mode with
`sessionDefaults(assistantKind)`, which calls the shared event-library configuration
with memory disabled. Personal sessions default to memory-free; team sessions
default to restricted. No authority or turn configuration is accepted from the browser.
Conversation list status distinguishes `stopped` from
`done`; both are derived from events, never a separate stored status.

Use `safeParse` when rejected input is expected, or handle the Zod error from `parse`.
Strict message schemas reject unknown fields, wrong discriminants and malformed values.
A matching static type does not guarantee a successful request or authorisation.
Callers must authenticate the socket, authorise operations and handle remote failures.

## Verification and dependencies

```sh
npm test -- libs/protocol
npm run typecheck -w libs/protocol/main
```

Tests cover valid and invalid messages. Server tests cover the runtime socket
boundary; Angular tests cover client handling. The package defines message shapes for
chat, settings and audit screens. It stores no recoverable state.
The only runtime dependency is Zod; the package is usable by browser and Node code.
See the [repository architecture](../../../README.md) and [plan](../../../plan.md).

The [validateEvent message](src/messages.ts) checks that the payload is JSON.
Pass the original JSON value to the event registry. Parsing a copy can discard
a field before the registry checks it. Extra fields on chat data, administrative
assistant rows, models and bindings must also be JSON. The
[message field tests](test/message-fields.test.ts) cover nested values.

Chat HTTP response schemas (`chatContextSchema`, `chatListSchema`,
`chatFeedSchema`, `chatRowSchema`) validate browser reads. Known display fields
are typed; unrendered event fields stay opaque. `WebSocketService.received` in the
web app delivers each validated envelope without Angular signal coalescing.
The optional `dispatcherReady` boolean travels in chat history and WebSocket
`ready` frames. Older servers omit it, which clients treat as ready. The field
does not name an internal process or maintenance command.

Audit history uses `auditFilterSchema`, `auditDetailFilterSchema`,
`auditResponseSchema` and `auditDetailSchema`: request/permit/conversation/turn
ids, event time, safe actor, command digest, separate decision and observed
outcome, integer cents and fixed readable reasons. Strict metadata schemas
reject private payload fields. Organisation filters include UTC bounds, event
family, actor id, outcome and event/request/permit reference. The list defaults
to 20 anchors and the detail defaults to 20 records; both stop at 50.
The Angular history views use this same contract; no event payload is passed to
browser rendering. See the [HTTP contract](../../../apps/server/README.robot.md#permission-scoped-audit-p3-19).
Publication records may carry `parentConversationId`, `childConversationId`,
`publicationKind`, `resultEventId` and `taskHref`. The server removes each chat id
unless the current reader may read that chat. Only a parent reader gets `taskHref`.
The event id is the saved parent entry. There is no asset count or file link because
the publication event has no file receipt. A missing result reference remains absent.

The People & groups screen uses `groupRowSchema`, `groupsResponseSchema`,
`groupReceiptSchema`, `groupChangeSchema` and `createGroupCommandSchema` for its
flat group reads and create command. `removeMemberCommandSchema` checks the
strict member-removal request. `addMemberCommandSchema` checks an addition with
the same three fields.
Spending reads use `effectListResponseSchema` and
`effectDetailResponseSchema`. Price table names can include version punctuation.
Detail accepts optional nullable `resolutionReceipt` with only `changeRef`, `eventId`,
`position`, `time`, `resolvedBy`, `outcome` and non-negative safe integer `settledCents`.
The field is optional for older replies; the current server always sends it, using null
when no resolution was saved. Unknown receipt fields are rejected. It confirms only
the saved resolution, separately from current money. The existing detail schema and
export are reused, so strict browser reads continue to accept the server's response.
For a 409 reply to a resolution request, `resolutionConflictSchema` requires a
string status. The browser reports insufficient evidence for `held`. Other
statuses trigger a fresh read for that call.
The browser sends one checked evidence entry when it settles or releases a hold;
the server contract still accepts one to ten entries.

`computerRecovered` describes the assistant's computer, rather than any one chat.
The browser compares `computerLostAt` with its last agent turn before showing a
lost-request notice. `lastConfirmedTurnAt` is calculated in the browser from loaded
turns that are Done; completed turns with lost output are excluded. It is not a
separate server field. Suspended and resumed computers use the starting state.

## Tool fields in chat rows

Organisation audit replies accept validated nightly memory action, personal scope kind,
random reference and optional root allowance metadata. Only the personal owner receives the
scope and member ids and a link to the existing maintenance status read. A prepared
record does not mean a run completed. The 100-cent allowance has its own field; it
does not use the charge field.

`chatRowSchema.data` allows optional strings `callId`, `serverId`, `toolName`,
`requestId` and `approvalId`. Tool rows check `status` as completed/failed;
decision rows check `outcome` as allow/ask/deny. Other rows keep their own string
values, including saved/kept_existing for delivered uploads. `durationMs` is a
non-negative integer. Tests parse all older conversation examples, HTTP feeds
and live delivery messages.
Message rows may also contain `attachmentIds`, an array of file ids. A missing
array keeps older messages readable.
The browser receives these fields through the existing feed and live messages.
Tool outcomes accept `evidence: dispatch_refused` for a refusal after a saved start and
before sending. These rows retain `outcome: not_dispatched`.
`tool.dispatch_recorded` rows use a strict display schema, not the stored event schema.
It reuses the event's field validators for `conversationId`, `turnId`, `callId`,
`serverId`, `toolName`, `requestId`, `logicalRequestId`, optional `approvalId`,
`startedAt`, `durationMs`, `outcome` and `evidence`. These are exactly the dispatch
fields retained by `chatDisplayData`. It refuses `adapter` and all other extra fields.
The stored event still requires full adapter evidence for adapter outcomes.
`apps/server/test/chat-display.test.ts` reproduces the fourth local live run for #574
with made-up identifiers. It checks the saved event, display selection, HTTP
feed, socket message and completed transcript, plus extra-field and invalid-value refusals.
Running tool lines and attempt lists are not rendered yet. Tests are in
`test/chat-mode.test.ts`.

## Member reads

Strict header, detail, directory and query schemas follow the
[member API](../../../docs/api/members.md), including separate pages and silo counts.

`memberAccessApplyingSchema` accepts only `{ status: 'access_applying' }`.
Web retries a directory or member detail read only for that body on HTTP 425.
`memberChangeConflictSchema` reads the optional string reason on a role or
removal conflict. [MemberRemovalCommand](src/member-removal.types.ts) comes
from `memberRemovalCommandSchema`. It requires a command ID, a non-negative
safe integer membership position and a review revision of 64 lower-case
hexadecimal digits. The [request tests](test/member-removal.test.ts)
also check for extra fields. `memberRemovalReceiptSchema` requires
`recorded`, a UTC removal time and `revoked` access. If `projection` is present,
both `iam` and `content` must be `applying` or `current`. The
[member reply tests](test/members.test.ts) cover these distinctions.

[Ownership](src/ownership.ts) checks each receipt’s data against the matching
[ownership event](../../events/main/src/ownership-events.ts). A transfer names the
new owner and the person who appointed them. Older transfers omit
`awaitingConfirmation`. A step-down names only the person who stepped down.
The [command and receipt types](src/ownership.types.ts) preserve these distinctions.
[Receipt tests](test/ownership.test.ts) reject a transfer paired with step-down
data or a missing member.

[Invitation acceptance](test/invitation-join.test.ts) checks two replies.
`sessionStatusSchema` keeps only the boolean `authenticated` field from
`GET /auth/me`. `invitationJoinReplySchema` checks the status and optional
string reason from `POST /members/join`. Both a first join and an already
accepted invitation can proceed to the entry check.
`InvitationJoinStatus` names the four outcomes. The browser needs only the
outcome to continue. The package journey uses `invitationJoinReceiptSchema`
to confirm the member ID too. Only a successful or previously accepted
invitation supplies a receipt. Ignore extra fields in either reply.

`invitationEmailInputSchema` checks the Admin's email input.
`invitationEmailSchema` checks the [reply](../../../docs/api/members.md#invitation-email),
which says that the person is confirmed when they accept. It carries no account
existence, verification or organisation claims.

`invitationCommandSchema` and `invitationStatusParamsSchema` follow the
[member API](../../../docs/api/members.md#create-and-renew-email-invitations).
`apps/server/test/invitations.test.ts` tests both routes.

[Provider replies](src/providers/README.md) have three readers. The registry
checks rows, routing and command receipts. The chat setup page reads the saved
default and the provider position. The model table reads rows and assistant
names from the same service. Keep those two views of the bindings response
separate. A list can describe model use without supplying a default.

[Setup](src/providers/setup.ts) checks the fields used by development and package
setup. Both wait for a saved `silo_default` row with a positive event position.
An empty list means the worker has not yet saved the choice. Direct setup also
needs `expectedProviderSequence` from that same reply. The next command uses
the saved receipt revision. Drain and switch-on take their revision, provider
position and drain position from one status read. The strict
[command](src/providers/chat-default.ts) requires a provider command id,
a positive revision and both non-negative positions. `ProviderSwitchOnCommand`
comes from that same validator.

Provider binding refusals use `providerChoiceRefusalSchema` to distinguish
permission, connection readiness and model eligibility. The browser checks
the reason before showing its message. `providerForbiddenSchema` also accepts
`unknown_price` for a refused model test. An unrecognised or malformed reason
leaves the HTTP refusal in place without claiming a specific cause.

Model access reads use `modelAccessResponseSchema` and
`modelAccessCandidatesResponseSchema`. A grant response carries at most 100 rows
and an exact `grantTotal`; it does not repeat the grant rows inside explanations.
Grant rows name the grantee kind, safe display name, source, latest event and
whether the content table has applied it. Personal assistant names use the owner's
display name and the words `personal assistant`.
The response keeps provider binding, enabled-model, key and verification facts as
`not_available_yet` until those event-backed records are available.
Candidate reads require a kind and use an optional id cursor and a limit from 1 to
100. Group candidates include only the count of current joined members.

Model grant writes use `modelAccessCommandSchema` and return
`modelAccessReceiptSchema`. The [HTTP contract](../../../apps/server/README.robot.md#model-grant-changes)
defines permission checks, conflicts and recovery. The editor uses
`modelAccessWriteReplySchema` to read a complete receipt or just the status
and optional refusal reason. An incomplete receipt cannot confirm a change,
even when it reports `appended`. Match the operation, command and model before
checking whether the saved grant has been applied.

`chatGroupsSchema` and `chatGroupSnapshotSchema` check the member-facing group
picker replies. `chatListSchema` accepts human group rows with their explicit
participants and optional recorded group association. See the
[group API](../../../docs/api/group-chats.md) for the server checks and limits.

`memberAccessSchema` and `memberDepartureSchema` check recorded access and versioned
departure reviews. They keep recorded grant sources separate from checked
person/assistant permissions and unavailable use readiness. Departure revisions bind
the actual checked inputs. Missing permission evidence makes the review incomplete.
`permissions.remove` is a boolean. The server enables it only for a complete
review of an active non-owner. The removal route still checks the review again.

## Tool installation

[Registration checks](src/tool-installation.ts) run in the browser. A
`registrySearchReplySchema` result contains up to 20 entries. Each has
a name and version of 1 to 200 characters, a description of up to 500
characters and an HTTPS address of up to 2048 characters.

`remoteRegistrationReplySchema` needs a string `changeRef`.
`hostedRegistrationReplySchema` also needs a string `serverId`.
`hostedChangeReplySchema` accepts `applied` or `unknown` with an optional
server ID. The [package store](../../../apps/web/state/tools/hosted-install.store.ts)
requires both `applied` and a server ID before checking admission.

`mcpDiscoveryStatusSchema` recognises `checking`, `needs_input` and `failed`.
An inventory needs a schema digest. It can omit the server version or tool
list by leaving out the corresponding object or list. Missing definitions
are labelled for rediscovery. The [contract tests](test/tool-installation.test.ts)
cover these defaults and registration differences.

## Tool audience and first review

[Tool access](src/tool-access.ts) defines separate checks for audience
editing and confirmation. The editor can show up to 100 grants, including
permission changes still applying. A saved reference holds only the original
command ID and action. A receipt identifies the server, command and operation.

First publication needs current content and permissions. Each grant carries
a current permission result and a recognised membership status or null.
This check has no limit of 100 grants. The
[confirmation store](../../../apps/web/state/tools/initial-review-confirmation.store.ts)
also requires a complete reply for this server before accepting confirmation.

A tool name in an explanation link contains 1 to 100 ASCII letters, digits,
underscores, full stops or hyphens. The [reply](src/member-inventory.ts)
can omit private details after a missing grant. The [tests](test/tool-access.test.ts)
check these name limits and the different audience rules.

## Tool publication

A publication command names the command ID, expected sequence and review
revision. `toolPublicationStatusSchema` requires a valid change reference
for an `applying` or `unknown` reply. A `disabled` reply needs no reference.

[Publication checks](src/tool-publication.ts) require a ready result with
the generation, change reference, three digests and the times of the
request and observation. Reject expired policies, future observations
and observations that predate the request. Check the saved command,
review revision and fragment digest whenever the policy names a publication.

First publication also requires the matching gateway observation for that
server, generation and configuration. Its source position must follow the
expected sequence and cannot exceed the policy sequence.
[Contract tests](test/tool-publication.test.ts) check malformed replies.
[Web tests](../../../apps/web/src/app/features/tools/integrations/publication-ready.spec.ts)
check command and revision matching and late replies.

## Hosted tool policy

`ToolModeCommand` identifies the command, connection, selected tool and
revision, requested mode and expected sequence.
`toolPolicyReplySchema` checks the outer reply. It does not confirm a save.
[`readSavedToolPolicy`](src/integrations.ts) requires an `appended` reply
and checks the saved policy with `toolPolicySchema` before returning it.
The [reply tests](test/tool-policy-reply.test.ts)
check missing and invalid policies and uncertain outcomes.

`toolPolicySchema.hostedRun` names the image and workload generation that supplied
the current hosted definitions. A saved start invalidates the old review and
publication until a matching capture, review and gateway acknowledgement exist.
`admissionExpiresAt` keeps the earliest image-check deadline in use-time policy.

`toolPolicySchema.startupReviewRequired` is optional for older stored policies and
browser replies. The event fold derives it from a declared hosted startup contract
or a saved startup refusal. Startup policies remain unpublished while their runtime
is unavailable. Existing per-call policies, including memory registrations without
a startup contract, keep their existing publication checks. The field grants no
access by itself.

## Control history

`requester_only` and `control_conflict` have fixed human-readable refusal descriptions
in auditReasons. Refusal records use the existing actor, time and event reference fields.

Audit records may include computer id, generation, takeover/lease references,
reviewed requester event and affected-turn count. These are references, never
bearer credentials. Private affected-turn lists are not part of organisation history.

## Dated MCP catalogue evidence

Tool lists carry check and expiry dates; undated lists cannot authorise calls.
`toolPolicySchema.driftHeld` is optional for older replies. The shared event fold
sets it after a saved tool change. The field reports a hold; it grants no authority.
Unchanged checks preserve the approval rule revision while advancing the write position.
The [projection contract](../../projections/main/README.robot.md#dated-mcp-catalogue-evidence)
records snapshot and expiry rules for #48 PR 1.

Tool policy replies also carry `silo` and `serverId`, taken from the saved events.
Older projected replies default these fields to null. The back end checks them during
replay; parsing a browser reply does not authorise a tool call.

## Inventory history availability

`myToolsSchema` checks the member view of the integrations register. Each row
has a tool server id, a name, the member’s status and a connection action flag.
`personalToolPermissionsSchema` returns tool names, nullable Ask/Block choices
and event positions. `personalToolChoiceSchema` accepts only a tool name, mode,
expected position and command id. The caller cannot supply a member id.

Departure routines and personal connections carry `absent_on_version` only after
a complete check. Known unsupported records carry `unsupported_history`. Missing,
changed or over-limit inventory inputs carry `unavailable`, with removal disabled.
The member inventory integration tests check overflow and the shared reply schema.

`chatListSchema` accepts optional nullable `nextCursor` alongside the existing rows.
New list replies include it; older replies remain valid. A non-null value requests the
next page of visible matches. Empty successful pages have a null cursor.
Group rows may omit `createdBy`: ordinary late joiners receive their join time and
current participants, without the original creator or group snapshot. See the
[server list contract](../../../apps/server/README.robot.md#chat-ui-reads-and-stop).

## Tool access explanation messages

`toolAccessExplanationSchema` checks the safe explanation reply. MCP member access
rows can carry up to 50 `toolExplanations` and a nullable `toolExplanationTotal`.
A null total means the full count could not be checked. Grant sources distinguish `direct`, `group`
and `assistant`. Profile history absence and IAM failure remain separate fields.
Publication and availability stay unavailable until the missing checks are built.
See the [API contract](../../../docs/api/members.md#tool-access-explanations).

The tool access route accepts either a full permitted explanation or a strict
missing-grant reply. The latter contains request ids, check time, permission results,
permission reasons, `complete: false` and `availability: unavailable`. It contains
no policy, catalogue, account, source or review-revision fields. Refused and failed
reads use the route's ordinary status replies. Member inventory rows retain their
admin-only tool explanation shape.

## Publication preparation (P3-4 PR 2a; Part of #45)

ToolPolicy optionally carries reviewRevision, the admin-chosen `identityTool` and
the strict publication intent. `personal-connections.ts` shares the key-save input,
safe profile metadata, reviewed connection settings, selection commands and missing-key
notice shapes. Personal selection and connection settings optionally carry
`allowedAssistantIds`. The notice reason `assistant_not_allowed` distinguishes a
consent refusal from a missing key without including any account identity.
The key-save input is a private HTTP command, never an event. Chat context optionally
advertises `personalConnections` for the notice reader.
These are saved facts, with no gateway readiness claim. Older policy replies still parse.

## Child invitation acknowledgement

`chatParticipantCommandSchema` accepts `historyReleaseAcknowledged: true` on an
addition. The server requires it for shared children and rejects it for ordinary
groups. Remove and leave shapes are unchanged. See the
[child invitation contract](../../../docs/api/group-chats.md#child-only-invitations).

## Hosted image admission receipts

`hostedAdmissionSchema` carries serverId, attemptId, imageDigest, platform,
queuedAt, status and optional checks. Status is checking, rejected, unavailable,
admitted or expired. Each check reuses the strict event receipt shape.
Attempt numbers are positive integers; queued requests contain no checks.

## Chat write replies

`chatAppendReceiptSchema` checks for an appended event and its positive sequence.
`chatMessageRefusalSchema` distinguishes a required welcome from a refusal on a
personal plan. The chat client checks the HTTP status before acting on a reason.
If a send reply is missing or malformed, `savedChatMessageSchema` checks the
saved status and command id from the change lookup. The client compares that id
with the original command before it clears the draft.

## Saved tool definitions

[The review validator](src/tool-definition.ts) checks the name, the input
schema, and the fields used in both saved versions. Named input fields may
be JSON Schema objects or booleans. Missing properties give an empty field
list. A malformed field prevents review. Keep additional JSON fields in the
full definition so an administrator can inspect them before approval.

## Saved gateway receipt

ToolPolicy optionally carries `configurationObservation`, using the strict event schema.
Older policy replies still parse. The field contains safe configuration references and
the observation date. It is a saved fact, not a live Ready status or call permission.

## Personal monthly budget

`chatContextSubscribeSchema` accepts optional `budget: true`. Only requesting
subscriptions receive `budget` in `chatContextMessageSchema`. `memberBudgetSchema`
contains nullable `limitCents` and `leftCents`, non-negative integer `usedCents`,
a UTC `resetAt` date and model rows with integer `usedCents`. Null means no assigned
limit; zero remains a configured hard stop. All amounts belong to the authenticated
member. Shared budgets expose their configured limit, not other members’ usage.
These fields pass the event package’s `RISKY_FIELD_NAME` pattern without exceptions.

## Saved budget stop replies

`budgetStopStatusSchema` strictly checks `not_stopped` or the saved stop id,
matching reasons, work execution, call statuses and observed positions. Reasons allow optional
`limitCents`, which the server includes only for the human message's author.
Each strict `calls` entry has a `reference` and a status: `held`, `possibly_sent`,
`charged` or `released`. Only held and possibly sent entries accept optional
`heldCents`; only charged entries accept optional `chargedCents`. Amounts are
non-negative integer euro cents. The server omits them for other participants.
No names, scope ids, configuration references or spending totals are accepted.
Approval cards accept an optional `turnId`; older replies still parse.

## Reviewed child answers

Final and interim text publication follow the [HTTP contract](../../../docs/api/group-chats.md#reviewed-child-publication).
`chatRowSchema` includes `publicationKind: final | interim`. The server selects the
published entry fields before decrypting text for HTTP and sockets.

## Reviewed child requests

`childReviewInputSchema`, `childStartInputSchema`, `childRetryInputSchema` and
`childRequestStatusSchema` check
the [child request API](../../../docs/api/group-chats.md#reviewed-child-requests).
`ChildRequestState.Unconfirmed` sends only `{ "state": "unknown" }` if the
requester cannot see a matching request. This gives no assurance that a lost
request failed. Only a queued or failed reply identifies the request.
The input defaults a missing allowance to 1,000 cents. The reply must include
the reviewed amount. `childReviewResponseSchema` checks that amount, the
source and assistant, audience, payer, signed review and expiry in milliseconds.
On a 409, `staleChildReviewSchema` distinguishes changed access from other
conflicts. Status and retry inputs are strict. Retry accepts only retryId and
failureEventId.

## Child origin replies

`chatOriginSchema` accepts exactly a linked parent id, title, source message id and
positive source position, or `{status: "restricted"}` alone. Both alternatives reject
extra fields. See the [origin contract](../../../docs/api/group-chats.md#child-origin).

## Reload cancellation position

ToolPolicy optionally carries `publicationRevision`, the positive saved event position
that invalidated approvals for a publication. It is distinct from the tool review position.
Older policy replies still parse. This field contains no tool text and grants no authority
without the matching saved publication and review.

## Saved budget stop notifications

`chatMessageSchema` and `serverMessageSchema` accept this strict `/ws` frame:

```json
{"version":1,"topic":"conversation","conversationId":"chat","type":"budget_stop","turnId":"original-turn","position":42,"generation":1}
```

It announces a saved stop for a visible human turn. It carries no stop id, amount,
reason, execution claim or call reference. The ordinary event at the same position
remains available to existing clients. The notification has no `row` or computer
fields. `position` belongs to the saved chat stop event, not the budget stream.

On notification or reconnect, the client GETs
`/api/conversations/:conversationId/budget-stops?turnId=original-turn`.
That read supplies the original stop id, reasons, execution status, calls and positions.
It can return unavailable while saved work is catching up. Unavailable never means
no stop or no previous effect. It never authorises another command or retries work.
A failed socket data read closes with code 1013. An authorised GET reports saved-history
failures as HTTP 503, never `not_stopped`.
The client replaces the status for that original turn; repeated delivery or GET
must not create a second notice. It retains the socket cursor and generation for
resubscription, and refreshes status even when no notification is replayed.

After refusal, the client clears protected status and ignores late socket and GET
callbacks from that subscription. A new selection or reconnect needs a new local
subscription revision so an old reply cannot restore access. Angular integration
and its delayed-callback tests remain with the screen work.

## Saved approval dates and cancellation reasons

`originalCallStatusSchema` checks the participant status reply for one original Ask
call. It requires the approval and logical request ids, turn and requester ids,
saved request and expiry dates, dated permit attempts and a retry result of
`eligible`, `unknown` or `ended`. Decision, end and dispatch observation dates
appear only when saved. The strict shape has no tool arguments, results or credentials.
The status read has its own route; the approval card shape is unchanged.

The [approval API](../../../docs/api/approvals.md) defines the optional UTC fields,
first-use retention and dated permit list. Dates come from approval event envelopes,
not read tables or the read clock. `approval.cancelled` has its own strict schema
with an optional `cancelReason`; old events still parse without one. Expiry uses
`approval.expired` and has no cancellation reason. Reads preserve unknown outcomes.

`apps/server/test/approvals.test.ts` checks restart, audit rebuild, delayed reads,
recorded causes, old cancellations, retry history and identical hidden-id refusals.
The reader recognises direct requester/assistant tool-grant revocations only.
Other access refusals do not invent cancellation evidence. A missing turn and
clock-only catalogue expiry still cancel without a reason. UI, native consent,
retry delivery and fresh-install qualification remain outside this change.

`childRequestStatusSchema` also accepts strict requester-only failed status with
stage, reason, attempt 1–3 and failureEventId. The server checks access before returning it.

## Account links and spending

`chatGptCommandSchema` binds each private status, start, callback or disconnect
command to a session digest and site origin. `chatGptResultSchema` permits only
OpenAI's registered authorisation endpoint as a redirect. The browser reads
account status independently of the return URL.

Only `connected` accepts `usage`. Times are Unix seconds. `currentChatGptUsage`
discards future readings and those at least five minutes old. It removes each
window at its own reset time. The provider may send up to two windows with
`windowDurationMins`, `usedPercent` and `resetsAt`. The independent
`manualResets.availableCount` can be zero. Its `expiresAt` list may be incomplete.
When any listed date passes, hide the count until a new reading arrives.
Never infer entitlement to send a message from this display.

`BudgetScope` names the organisation, group and assistant limits.
`EffectState` distinguishes a call with a missing outcome from a recorded
decision awaiting application. Only `settled` or `released` is valid on a
resolution or its receipt. `EffectEvidenceKind` selects the fields of each
proof. `ObservationOutcome` records each attempt independently of its charge.
`EffectReason` names the reasons a call needs review.

`budgetResponseSchema` reads the `budget` field in a response to GET or POST
`/api/org/models`. It ignores other top-level fields. Only a 422 reply matching
`spendingChoiceRefusalSchema` exactly (`status` set to `refused` and `reason` set
to `spending_choice_unavailable`) lets the editor offer a different paying
group or assistant. Other unsuccessful replies do not confirm a save.

The budget summary sends `monthlyLimitReached` and `dailyLimitReached` for the
organisation and `monthlyLimitReached` for each group or assistant. These flags
compare exact recorded usage to the limit even when rounding for display
makes a positive balance look like zero.

## Named spending choices

`budgetChoicesQuerySchema` accepts only `kind: paying_group | assistant`, optional
stored-id `after` and `limit` (default 20, maximum 50). Choice names reuse the stored
team name schema. Choice ids and continuation accept saved resource ids, including a
colon, while rejecting NATS wildcard and separator characters. Save-command ids keep
their existing narrower validation; displaying an older id does not authorise a save.
`budgetChoicesResponseSchema` strictly checks `status: current | applying`, up to
50 rows and nullable `next`. Each strict row carries `id`, `displayName`, positive
resource `sequence` and a strict `cap`: `set` with non-negative safe integer
`ceilingCents`, `not_configured`, or `unavailable`. It accepts no totals.
See the [server contract](../../../apps/server/README.robot.md#named-spending-choices)
for filtering, loading and access checks.

## Call spending pages

`spendingCallsQuerySchema` and `spendingCallsResponseSchema` define the strict
calls-only [spending API](../../../apps/server/README.robot.md#bounded-call-spending).
Only bounded limit, continuation, payer/assistant filters and optional `month` are accepted.
`month` is strict `YYYY-MM` (01–12), meaning the original UTC reservation month.
It combines with both other filters and is bound into the signed continuation.
Rows contain safe references, original UTC dates, integer euro cents and accounting
evidence. Settled cents may be null; recorded zero remains zero. Replies carry
checkpoint, generation and continuation, without page totals or private work fields.
The server tests check these schemas alongside the current finance access rules.

## Saved integration facts

`integrationFactsSchema` strictly separates `installed`, `connected`, `allowedFor`
and `availability`. Dates and safe event/configuration references describe saved evidence.
Grant receipts are capped at 100; incomplete lists carry a null total. Publication retains
Disabled, Applying, Unknown and Ready. Availability cannot be Ready without a selected
requester and assistant, so this contract permits only unavailable. Account mode `none`
means no account required; other account verification remains unavailable.
See the [server contract](../../../apps/server/README.robot.md#bounded-saved-integration-facts-part-of-623).

## Role and ownership audit detail

Audit operations also include `role_change`, `transfer_intent`, `appointment`,
`ownership_confirmation` and `step_down`. Optional previousRole, newRole and appointmentId
carry only event-proved facts. The detail-only `progress` object has `readModel` and `iam`
(current/applying) plus a fresh UTC `checkedAt`. It reports receipt processing, not the
person's current role, permission to act, or proof that a later change did not supersede it.

Removal uses the existing optional `memberId`, fixed `reason` and `progress` fields with
`operation: remove`. No new field name is introduced. Both current receipts prove only
that this exact removal reached the members table and permission service. They do not
prove departure cleanup finished; cleanup state is absent from this contract.

## Saved effect spending pages

`spendingEffectsQuerySchema` and `spendingEffectsResponseSchema` define the strict
[saved effect API](../../../apps/server/README.robot.md#bounded-saved-effect-spending).
Queries accept only a limit, optional permit and continuation. Replies contain safe
saved event fields, integer euro cents, checkpoint, generation and next page.
Records stay separate from current effect state. Private evidence and usage are excluded.

## Saved resolution history

Audit records accept optional `savedOutcome: settled | released`. The existing
`amountCents` is the resolution's chosen integer euro-cent amount, including zero.
The existing actor, event, time, position and command digest identify that saved
choice. `status: recorded` does not imply an external result or a released hold.
Budget settlement and gateway observations keep their own records and meanings.
Older replies without `savedOutcome` remain valid. The strict schema accepts no
evidence references, usage, private text or credentials.

## Approval reply evidence

Approval cards accept optional boolean `toolReplied`. Missing values keep the older
unconfirmed presentation. The server derives it from matching adapter dispatch evidence;
it is separate from `state` and `canRetry`. See [approval replies](../../../docs/api/approvals.md).

## Current accounting beside saved resolution history

Audit detail records also accept optional strict `currentAccounting`. A `current`
result includes UTC `checkedAt`, non-negative safe integer `sequence` and `generation`,
`state: held | settled | unknown | not_dispatched`, integer euro `heldCents` and
nullable `settledCents`. Null means no recorded settlement, never zero.
An `applying` result includes the check time and optional position/generation, without
money. An `unavailable` result includes only status and check time. No result claims
that the saved resolution caused current accounting or that execution finished.
The saved resolution fields remain separate. Older replies can omit this field.

## Current effect pages

`currentEffectsQuerySchema` accepts only limit and continuation.
`currentEffectsResponseSchema` checks bounded rows with safe state, integer euro cents
and positions. Null settlement differs from zero. Extra fields are refused.
See the [current effect API](../../../apps/server/README.robot.md#bounded-current-effect-pages)
for access, deadlines, continuation bindings and failure replies.

## Private completed replies

The strict `private_reply` notification has no saved position. It reuses chat data
fields `text` and `turnId`, with conversationId, turnId, threadId, generation and
inputGeneration. See the [server contract](../../../docs/process/p4-15-pr3j/README.robot.md).

`privateOutputClearedSchema` strictly checks `private_output_cleared`: version 1,
topic conversation, conversationId, turnId, threadId, positive generation and
inputGeneration. It accepts no payload, position or additional fields.

`serverMessageSchema` includes `privateReplySchema` and `privateOutputClearedSchema`.
Both stay outside `chatMessageSchema`, the contract for updates with a position.
The browser delivers private messages to current listeners only. Neither changes
the last saved position.

`chatUpdateKind` exposes the four ordinary updates from the chat schema. An
`event` can carry a saved row, `ready` marks the end of catch-up, `resync`
requests a reload and `refused` closes access. A `budget_stop` notice also has
a position but must include the turn id.

## Add-on requests

`addonRequestInputSchema` and `addonDecisionInputSchema` share the event field
checks. `addonRequestsSchema` returns rows with the requester name and time,
a nullable added or declined decision, and the admin's reviewed tool choices.
The member list has no tool choices. Neither input accepts a caller-supplied
member id. The server binds the actor to the signed-in session.
The [request and decision types](src/addon-requests.types.ts) use the checked
output, including trimmed names, purposes and decline reasons.
[Command results](src/addon-requests.ts) contain only a status. A refusal
also requires a recognised reason. The [tests](test/addon-requests.test.ts)
reject extra fields such as the internal failure cause.

## Desktop viewing

The [admission reply](src/live-view.ts) has a non-empty ticket and session id.
The browser sends the ticket only when opening the viewing socket.
A pause notice contains only `lease: 'paused'`. A valid notice has `lease: 'valid'`
and two safe integer times, `at` and `until`. Both refer to Server's clock.
The [lease checks](test/live-view.test.ts) require a non-negative start and
one to 1,500 ms remaining. Extra fields invalidate either kind of notice.

## Memory commands

[Memory changes](../../memory/changes/README.robot.md) uses the
[save](src/memory/save.ts), [correction](src/memory/correct.ts) and
[forget](src/memory/forget.ts) input checks. The first two reuse the text
and content checks from Events. Both correction and removal require a
positive expected revision. The path must contain only a string `scopeId`
and a `memoryId` that passes the Events record id check. Memory resolves
the scope and checks access before reading the body.

Use `memoryAgentCorrectionCommandSchema` for assistant corrections. It
requires `dependsOn`, even for an empty list. A human correction refuses
this field. The [target tests](test/memory-target.test.ts) cover both forms.

The [result checks](src/memory/changes.ts) keep only fields that Web uses.
A save needs a scope, a fact, a positive revision and the time it was saved.
A correction needs an acceptance time. Removing a fact requires `hidden: true`.
Only completed removal requires a removal time. Only an explicit `memory_busy`
503 lets a save use the same command again. The [receipt tests](test/memory-changes.test.ts)
separate all three operations and cover missing evidence.

## Memory reads

[Read checks](src/memory/reads.ts) require a non-empty scope id and a count
matching the returned rows. A row with reason `page_limit` retains only its
id and revision. A detail with status `unavailable` must carry a reason and
cannot return text. Keep a source reference only for `available`. Refused
and unavailable sources retain their status alone. Only an HTTP 503 with
`status: unavailable` and `reason: permissions_applying` tells Web to wait
for access to take effect. [Tests](test/memory-reads.test.ts) cover malformed
scopes, pages, missing references, removal notices and the retry condition.
