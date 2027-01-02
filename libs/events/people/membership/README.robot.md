# Membership payloads

Import checks directly from `@opencrane/events-people-membership`.
[Membership](src/membership.ts) checks the data inside a saved event.
[Membership records](src/records.ts) pairs each event type with its stream,
validator and example. These checks grant no permission and append no event.

## Replay and audit

Import `identityEvents`, `legacyMemberRole`, `memberCommandRefusedSchema` and
`departureCleanupCompletedSchema` directly from
`@opencrane/events-people-membership/records`. The registry uses the definitions
in catalogue order. The role reader accepts earlier role text, returns an
empty string for removal and returns no value for unrelated events. It rejects
a missing or non-text role on a join, installation or role change. Confirmation
on the ownership stream identifies an owner.

`MemberEvent` names membership changes. `MemberOperation` separates inviting
someone from accepting an invitation. A refusal records two digests and a
reason from `MemberRefusal`. A departure
lists up to 100 completed actions in each of four groups covering teams,
grants, the assistant and the Computer.

## Shared choices

`MemberRole` names owner, administrator and member roles.
`MembershipSource` identifies local and directory membership.
`PersonalAssistantChoice` distinguishes provision from no assistant.
Their validators are `memberRoleSchema`, `membershipSourceSchema` and
`personalAssistantChoiceSchema`. Older records can omit the latter two fields.

## Organisation and members

`org.created` requires a non-empty organisation name.
`silo.owner_bootstrapped` requires a verified identity for `bootstrap-owner`.
The record fixes the role to `owner` and rejects invitation IDs and assistant choices.
`member.invited` carries the invitation ID, member ID, email, role and inviter.
Older invitations may omit the external identity and expiry time.
[People](../../../people/invitations/src/join.ts) checks both before acceptance.
`member.joined` stores the display name and role. Records saved before the current
acceptance flow may omit the invitation ID and the identity.
Use `MemberJoinedData` from `@opencrane/events-people-membership/types` for checked data.
`member.role_changed` stores the previous role, the new role and the member who changed it.
`member.removed` accepts an optional reason code and an optional review revision
of 64 lower-case hexadecimal characters.

## Teams

Use `TeamMembershipEvent.Added` and `TeamMembershipEvent.Removed` from
`@opencrane/events-people-membership` when replaying changes to a team.
`changesTeamMembership` matches only those two records. A team creation
or a departure from the organisation has a different effect on access.

Import `teamCreated` from `@opencrane/events-people-membership` to identify
`team.created`. The team name cannot contain a NUL character. The creation and addition
records can identify the membership source as `local` or `identity_provider`.
A removal requires the member who removed the person. All records reject extra fields.

## Verification

Run `nice -n 10 npm run typecheck -w @opencrane/events-people-membership`.
The [examples](test/membership.test.ts) pin old invitations, role and reason
checks, team names and changes to the team roster. The
[registry tests](../../../../tests/events/contracts/test/registry.test.ts) check the complete event.
