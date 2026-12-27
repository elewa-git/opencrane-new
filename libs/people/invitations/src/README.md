# Invitation source

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [People and access](../../README.md) › [Member invitations](../README.md) › Invitation source

Start with the invitation commands because they define how an invitation is issued, repeated
and renewed.

## Main files

- [models](models/README.md) — Describe accounts and the result of joining
- [admission.ts](admission.ts) — Find or reserve the member id for a sign-in account
- [account-membership.ts](account-membership.ts) — Decide whether a membership belongs to an
  account
- [invitation-access.ts](invitation-access.ts) — Let a recent first owner invite while
  permissions catch up
- [invitations.ts](invitations.ts) — Issue, renew and report on invitations
- [saved-invitation.ts](saved-invitation.ts) — Recognise a repeated or conflicting invitation
- [join.ts](join.ts) — Accept an invitation and record the new member
- [join-request.ts](join-request.ts) — Check the details sent by the person joining
- [invitation-acceptance.ts](invitation-acceptance.ts) — Decide whether this account may accept
- [refusals.ts](refusals.ts) — Record refused membership changes without private input

[Verification](../README.robot.md#verification)
