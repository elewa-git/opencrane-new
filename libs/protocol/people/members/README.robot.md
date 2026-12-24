# Accounts and directory replies

Read the [package guide](README.md) first.
Import the checks from `@opencrane/protocol-people-members`.
Import `AccountResponse` and `MemberRemovalReceipt` as types from
`@opencrane/protocol-people-members/types`.

`MemberChangeResult` distinguishes a saved command, a refusal and a missing receipt.
`MemberProgress` describes the state of a read or an update. A recorded
command can still be waiting for the directory to catch up.

## Account and role fields

`accountResponseSchema` checks the reply to `GET /api/account`. Missing name
and verified email are null. It accepts the public provider label, role and
the name and membership source of up to 100 groups, as in the member directory.
A null group list means the group projection is still catching up.
It rejects member ids, group ids and grants. `assistant` uses the welcome assignment values. `next` is `survey`,
`persona` or null. The website reads the organisation name from its page.

`memberHeaderSchema` requires literal false role and removal flags.
`memberDetailSchema` accepts booleans for those flags. The directory accepts a
boolean `permissions.invite`; it does not give a Member directory access.
The role command and invitation share the Member and Admin choices from
[People events](../../../events/people/membership/README.md). Ownership changes
separately. An invitation receipt uses the [append status](../../record/receipts/src/append-receipt.ts)
with the saved sequence. Its directory progress can still be pending.
`memberRoleCommandSchema` also checks the member position.
`memberRoleReceiptSchema` checks the saved event reply. `memberRoleStatusSchema`
also checks the effect and separate content and IAM progress from the status GET.

## Member reads

[Membership events](../../../events/people/membership/README.robot.md) supply
the role, membership source and personal assistant choices for member replies.

Strict header, detail, directory and query schemas follow the
[member API](../../../../docs/api/members.md), including separate pages and silo counts.

`memberAccessApplyingSchema` accepts only `{ status: 'access_applying' }`.
Web retries a directory or member detail read only for that body on HTTP 425.
`memberChangeConflictSchema` reads the optional string reason on a role or
removal conflict. [Member removal](../removal/README.robot.md)
checks the request against the fields from the departure review.
`memberRemovalReceiptSchema` requires
`recorded`, a UTC removal time and `revoked` access. If `projection` is present,
both `iam` and `content` must be `applying` or `current`. The
[member reply tests](test/members.test.ts) cover these distinctions.

[Invitation acceptance](test/invitation-join.test.ts) checks two replies.
[The session check](../../identity/sessions/README.robot.md) keeps only the boolean `authenticated` field from
`GET /auth/me`. `invitationJoinReplySchema` checks the status and optional
string reason from `POST /members/join`. Both a first join and an already
accepted invitation can proceed to the entry check.
`InvitationJoinStatus` names the four outcomes. The browser needs only the
outcome to continue. The package journey uses `invitationJoinReceiptSchema`
to confirm the member ID too. Only a successful or previously accepted
invitation supplies a receipt. Ignore extra fields in either reply.

`invitationEmailInputSchema` checks the Admin's email input.
`invitationEmailSchema` checks the [reply](../../../../docs/api/members.md#invitation-email),
which says that the person is confirmed when they accept. It carries no account
existence, verification or organisation claims.

`invitationCommandSchema` and `invitationStatusParamsSchema` follow the
[member API](../../../../docs/api/members.md#create-and-renew-email-invitations).
`apps/server/test/people/invitations/invitations.test.ts` tests both routes.
