# Membership contracts

Import `MemberAccount` and `sameAccount` from
[`@opencrane/people-invitations/account-membership`](../invitations/src/account-membership.logic.ts).
Look up a signed-in identity through
[`@opencrane/people-invitations/admission`](../invitations/src/admission.ts). Read the current role
and permission receipts through [`@opencrane/people-access/member-authority`](../access/src/member-authority.ts).
Server selects the signed-in account and handles HTTP responses. The command
checks access again before saving a change.

## Ownership

Use [`@opencrane/people-ownership`](../ownership/src/commands.ts)
for appointments, stepping down and access to saved outcomes. A transfer
requires an active successor and confirmation. Stepping down requires another
active owner. Check current membership and permissions before returning an
earlier result. A retry must match the actor, action, target and preceding
position. Load histories before the two-second write check, keep the earliest
checked positions and append once at the expected ownership position.

Status reads skip receipts for `ownership.stepped_down`. Appointments still
require their permission receipts. Server keeps the HTTP response and the
check for when an appointment has been confirmed.

Import `currentMembership` from `@opencrane/people-ownership/state` for the saved role
and its positions. Keep the check
that a confirmed owner is an active member. `currentAdmission` reuses the
member summary. `currentOwnershipMembership` also reads the complete owner set.
The worker imports `ownershipConfirmationHandler` from `@opencrane/people-ownership/confirmation`.
It confirms a saved request once and checks the
member is still active. The seed handler checks the global position before appending the initial list.

## Paying groups

Import both checks from `@opencrane/people-access/paying-group`.
`groupMembership` checks the requester and group creation. Pass the silo binding
in [GroupMembershipOptions](../access/src/member-authority.types.ts) with
the existing deadline and applied-event check when available.
`payingGroupAuthority` also checks all changes to the group. Its binding remains
optional for callers that only check saved records. Its final check uses the earlier caller
deadline or two seconds from the start. A change to either position refuses use.
When a member has left the silo, `activeSiloMembershipRequiredMessage` identifies
the refusal. [Desktop control](../../computers/control/main/README.md) must
honour it even when OpenFGA still grants the team permission.

## Effective access

`activeMember` preserves an existing write deadline and rechecks membership positions.
`readActiveMember` checks the role and applied permissions once for a read.
Use the [permission names](../access/src/member-authority.types.ts) unchanged
when calling Authz. Reads default to `member`. For `admin`, require a saved
`admin` or `owner` role before checking the `admin` relation in OpenFGA.
Keep the original `MemberAccessRefused` class when a role or permission is missing.
Group commands import the same class as `GroupRefused` from `@opencrane/people-access/member-authority`.
If the permission is present, check that every saved change has been applied.
A missing receipt raises `AuthorityApplying`. A service outage remains an error.

The [ownership access tests](../../../apps/server/test/people/ownership/ownership-access.test.ts)
check both relations while a promotion is waiting for OpenFGA.

## Personal assistant ID

Import `personalAssistantId(silo, memberId)` from
[`@opencrane/people/personal-assistant-id`](src/membership/personal-assistant-id.ts).
The ID is `personal-` followed by the first 32 hexadecimal characters of the
SHA-256 digest of the silo, a NUL separator and the member ID. This calculation
reads no events. It cannot establish whether the person requested an assistant
or whether one was created.

[Computers](../../computers/lifecycle/src/lifecycle.ts) checks the saved choice
and membership before creating the assistant. [Welcome](../../agents/personal/onboarding/welcome/src/welcome.ts)
verifies the saved creation record. [Models](../../models/access/src/grants.ts)
checks membership, completion and the assistant's owner before granting the
assistant access to personal Memory.

## Initial chat participants

Use `conversationParticipation(creation)` from
[`@opencrane/people-access/initial-joins`](../access/src/initial-joins.ts) to
parse the creation record and map each original participant to that event.
Each call creates a separate map. Removing a join affects only that map.
This function reads no streams and makes no decision about present access.

[Conversations](../../conversations/main/README.robot.md#participation) also
exports a function named `conversationParticipation` through
`@opencrane/conversations-participation/access`. Use that one to check current participation.

## Shared chat access for delegated work

[Models](../../models/decisions/native-delegation/src/descendant-admission.ts) passes the loaded side
chat, silo, requester and deadline to `sharedAdmissionAccess` from
[`@opencrane/people-access/shared-admission`](../access/src/shared-admission-access.ts).
People reads the parent chat once. It saves the position of the last event on
that chat's own stream, excluding a close from its separate participation stream.
It uses the last supplied event for the side chat. The first check also reads
both participation streams and the creator's membership from the start.

For inherited access the creator must still be active. The requester and
creator must each retain the parent join recorded when the side chat began.
Check both the event ID and position. Rejoining the parent
cannot restore that access. A direct invitation must record `shared_child` and
`explicit_child`. Closing the parent alone leaves the side chat open.

Call the returned function with the original access deadline. It checks for
events after each saved position and reports whether anything changed.
A lost join, a close of the side chat, a position moving backwards or a change
from a different silo stops the check. Models repeats its checks until stable
within the [original time limits](../../models/decisions/README.robot.md#shared-child-records).

## Group changes

`ParticipationOptions` carries the silo, event store, database query interface
and permission binding. Conversations and Memory use these four fields to check
access to a source message. `GroupOptions` adds the member lookup.
[Server](../../../apps/server/src/members/group-routes.ts)
uses these settings for group, ownership and role requests.
The group route imports `GroupOptions` from `@opencrane/people-groups/options`,
`readActiveMember` from `@opencrane/people-access/member-authority` and
`RequiredMemberPermission` from `@opencrane/people-access/member-permissions`.
It checks the admin permission after loading the requested details.
[Member reads](../../../apps/server/src/members/directory/read-routes.ts) pass the wider
[Tools settings](../../tools/accounts/main/src/options.types.ts) to
[Inventory](../../../apps/server/src/members/directory/inventory-routes.ts) to check tool access.

Import `groupCommand` directly from `@opencrane/people-groups` for creation, addition
or removal. [The shared command](../../protocol/people/groups/src/group-command.ts)
requires the action, command identifier and target. Keep the command identifier
when retrying. `GroupConflict` distinguishes a conflicting request from an access
refusal. `GroupRefused` is the same class as `MemberAccessRefused`.

## Identity and invitations

Use [`@opencrane/people-invitations/access`](../invitations/src/invitation-access.ts)
to look up the inviter. The invitation routes use `InvitationEmailOptions`,
which keeps the member lookup and accepts an optional query interface and clock.
Reading full progress for a saved invitation requires the query interface.
For the same account within 30 seconds of its first
owner claim, wait up to five seconds for the member lookup, ownership worker
and OpenFGA receipts. Check every 100 ms. Server supplies the request logger.

[`@opencrane/people-invitations`](../invitations/src/invitations.ts)
checks the administrator before loading the target history. Check up to 100
matching accounts and 10,000 events per history under the ten-second read
deadline. Then check the actor, ownership, target and matching member streams
within two seconds. An invitation expires after seven days. Keep the actor,
input and expected position when retrying. When checking a saved change,
prefer the invitation over a refusal. It needs no permission update.

[`@opencrane/people-invitations/join`](../invitations/src/join.ts)
checks the account and any prior removal before recovering a retry.
Require the same verified email address and a sign-in at most an hour old.
Check the inviter, invitee and ownership streams within two seconds, then
recheck expiry. For an email invitation without a bound account, check the
captured `member-*` position again and use it as the append condition.
The saved event ID distinguishes this join from a concurrent retry.

`sameAccount` compares the issuer and subject. `deriveAdmission` checks up to
10,000 member events for an existing invitation or membership. A conflicting
account gives `identity_mismatch`. Multiple current matches give `ambiguous`.
For a new member, try at most 20 IDs derived from the silo, issuer, subject and
admission number. Skip removed memberships. Return `admission_limit` if all
20 have ended.

`readActiveIdentity` reads candidate IDs and the members checkpoint in one query.
Include changes up to the captured member stream position. Return `backlog` after
10,000 unapplied events. Reject an invalid checkpoint, more than 100 candidates,
foreign events, an incomplete stream or more than 10,000 events for a candidate.
Use the same ten-second deadline for all event reads. Return `active` only for
one joined account. Other outcomes are `none` and `ambiguous`.

## Refusals

Import `MemberRefusal` and `MemberAccessStatus` from [its module](src/membership/guard.ts) using
`@opencrane/people/member-refusal`. Keep one constructor so callers can recognise
the error with `instanceof`. Server chooses the status code and response.
The error retains the original cause when supplied.

`recordMemberRefusal` accepts `invite` and `join`. It appends
`member.command_refused` to `memberaudit-<memberId>` with a two-second deadline.
The command ID covers the silo, actor, operation, member ID, reason and UTC day.
The event stores digests of the original command ID and input. Invalid input
or an unavailable audit record returns `false` without changing the refusal.

`refusalHistory` checks the silo, subject and member ID before returning refused
commands. All audit events count towards the 10,000-event limit and determine
the expected position for the next append.

## Access reviews and directory totals

[`@opencrane/people-inventory`](../inventory/src/inventory.ts)
reads indexed references and verifies up to 10,000 saved events. Retain
group removals and revoked grants until the permission service has confirmed
them. Missing receipts or unsupported records can prevent a complete review.
Use the [grant resources](../../events/grants/src/changes.ts) `readFacts` and
`writeFacts` when checking Memory. Wait for each grant or revocation to reach
the permission service before returning the review.
The review version includes the recorded positions, index generation,
routine version and retained content. Keep the member and ownership positions
in `reviewedRevision`.

[`retainedContent`](../inventory/src/retained-content.ts) checks both
the computer and conversation projections. It returns totals and dates
without message text. Outside the short write check it can inspect a single
new conversation to see if it concerns this member. During removal, pass
`false` to `checkCurrent` so pending chat history cannot be loaded.

[`@opencrane/people-inventory/counts`](../inventory/src/read-counts.ts)
allows five seconds for event reads. Assess the members and groups checkpoints
separately. Over 500 member events, leave the member and invitation totals
unavailable. A missing checkpoint means the corresponding counts are still
applying. Server supplies the logger for these reads and invitation access.
Fastify supplies only the logger type at development time.

## Roles and removal

[`@opencrane/people/roles`](src/membership/roles.ts) checks the administrator,
target and ownership history before a two-second check on those streams.
Owners must use an ownership command. After a self-demotion, the original
actor can still read their own receipt. Use the later of the role and
appointment positions to check the members projection. Check the permission
receipts for both events when an appointment applies.

[`@opencrane/people/removal`](src/membership/removal.ts) first checks the
[removal command](../../protocol/people/removal/README.robot.md) with
`memberRemovalCommandSchema`. It then checks the saved request and target
before loading the inventory. Require a complete review
with the same revision. After loading membership history, check the saved
access positions, verify the inventory again, then recheck access before
one conditional append. The [review rules](src/membership/removal-review.logic.ts)
recover a saved removal only for the same command, administrator, review revision
and preceding member position. Import `RemovalConflict` from
`@opencrane/people/removal-review` to distinguish a conflicting request from
an unavailable event store.

Cleanup status reads at most 10,000 audit events within two seconds. Require
a matching `member.departure_cleanup_completed` for the removal. A missing
completion stays `applying` for up to 15 minutes, then becomes `unknown`.
An unreadable audit stream also gives `unknown`. Neither state restores access.
The [cleanup result](src/models/removal-cleanup.model.ts) includes the time and
sections of the first matching completion only after the whole audit stream passes
the checks.

## Departure cleanup

The [Ops handler](../../../apps/ops/src/departure-cleanup.ts) imports
[`@opencrane/people/departure`](src/membership/departure/cleanup.ts).
Check the original removal and its review revision before loading resources.
Reject a later join, removal or owner bootstrap. Check the inventory generation
and stream positions before using the selected groups, assistants and grants.
Read at most 10,000 events across those streams. A missing or stale index
leaves cleanup pending for another attempt.

Use `cleanupId` to identify one change by silo, removal, event type, stream and
resource. `appendChanges` skips a saved ID and checks the member position again
before each conditional append. Keep the original deadline from Ops, including
when [Computers](../../computers/lifecycle/src/departure.ts) confirms a loss.
Ops checks permission receipts before writing completion. Run the
[departure tests](src/membership/departure/README.md#how-to-run-or-test-it).

## Audit progress

`readMembershipProgress` checks the exact event IDs applied by the members
projection and the permission service. Ownership transfer requires confirmation.
A refused join gets no admission progress. If permission progress is unavailable,
the operation throws and the server withholds the result.

## Checks

The [server tests](../../../apps/server/test/README.md) exercise these operations
through the public packages. The real service fixtures need the NATS test binary,
PostgreSQL and OpenFGA.

```sh
nice -n 10 npx vitest run apps/server/test/identity/email-admission.test.ts apps/server/test/people/members/member-refusals.test.ts
nice -n 10 npx vitest run apps/server/test/people/groups/groups.test.ts apps/server/test/audit/access/audit-membership.test.ts
nice -n 10 npx vitest run apps/server/test/people/invitations/invitations.test.ts apps/server/test/people/invitations/member-joined.test.ts
```
