# Member invitations

[Member invitations](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-invitations/admission` | [src/admission.ts](src/admission.ts) |
| `@opencrane/people-invitations/access` | [src/invitation-access.ts](src/invitation-access.ts) |
| `@opencrane/people-invitations` | [src/invitations.ts](src/invitations.ts) |
| `@opencrane/people-invitations/join` | [src/join.ts](src/join.ts) |
| `@opencrane/people-invitations/refusals` | [src/refusals.ts](src/refusals.ts) |
| `@opencrane/people-invitations/account-membership` | [src/account-membership.logic.ts](src/account-membership.logic.ts) |
| `@opencrane/people-invitations/join-request` | [src/join-request.schema.ts](src/join-request.schema.ts) |
| `@opencrane/people-invitations/models/join-result` | [src/models/join-result.model.ts](src/models/join-result.model.ts) |
| `@opencrane/people-invitations/saved-invitation` | [src/saved-invitation.logic.ts](src/saved-invitation.logic.ts) |

## Contract

- `deriveAdmission` checks saved membership changes before trusting a match from the read
  table.
- `recordMemberRefusal` records a refusal once per actor, operation, member, reason and UTC
  day, without keeping the rejected input.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/invitations
```
