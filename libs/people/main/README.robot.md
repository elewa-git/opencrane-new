# Membership contracts

Import the public operations and `MemberAccount` from `@opencrane/people`.
The server owns session selection, HTTP status codes and the final access check.

## Ownership

Use `currentMembership` for the saved role and its positions. Keep the check
that a confirmed owner is an active member. `currentAdmission` reuses the
member summary. `currentOwnershipMembership` also reads the complete owner set.
`ownershipConfirmationHandler` confirms a saved request once and checks the
member is still active. The seed handler checks the global position before appending the initial list.

## Paying groups

`groupMembership` checks the requester and group creation. `payingGroupAuthority`
also checks all changes to the group. Its final check uses the earlier caller
deadline or two seconds from the start. A change to either position refuses use.

## Effective access

`activeMember` preserves an existing write deadline and rechecks membership positions.
`readActiveMember` checks the role and applied permissions once for a read.
Keep the original `MemberAccessRefused` class for access failures.

## Group changes

`groupCommand` accepts creation, addition or removal. Preserve the command identifier
when retrying. `GroupConflict` distinguishes a conflicting request from an access
refusal. `GroupRefused` is the same class as `MemberAccessRefused`.

## Identity and invitations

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

`idSchema` is the same object as `chatIdSchema` from `@opencrane/events`.
The [server guard](../../../apps/server/src/members/guard.ts) re-exports it and
`MemberRefusal` from People. Keep one constructor so callers can recognise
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

## Audit progress

`readMembershipProgress` checks the exact event IDs applied by the members
projection and the permission service. Ownership transfer requires confirmation.
A refused join gets no admission progress. If permission progress is unavailable,
the operation throws and the server withholds the result.

## Checks

The [server tests](../../../apps/server/test/README.md) exercise these operations
through the public package. The real service fixtures need the NATS test binary,
PostgreSQL and OpenFGA.

```sh
nice -n 10 npx vitest run apps/server/test/email-admission.test.ts apps/server/test/member-refusals.test.ts
nice -n 10 npx vitest run apps/server/test/groups.test.ts apps/server/test/audit-membership.test.ts
```
