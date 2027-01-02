# Ownership changes

[Ownership changes](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/people-ownership` | [src/commands.ts](src/commands.ts) |
| `@opencrane/people-ownership/confirmation` | [src/ownership-confirmation.ts](src/ownership-confirmation.ts) |
| `@opencrane/people-ownership/state` | [src/ownership.ts](src/ownership.ts) |
| `@opencrane/people-ownership/access` | [src/ownership-access.procedure-step.ts](src/ownership-access.procedure-step.ts) |
| `@opencrane/people-ownership/request` | [src/ownership-request.schema.ts](src/ownership-request.schema.ts) |

## Contract

- `ownershipState` rebuilds ownership from member events, with appointments and owner changes
  kept in one stream per silo.
- `currentMembership` reads the member and ownership streams and returns their positions.
  `currentOwnershipMembership` also looks up the confirmations for other appointees.
  It keeps the extra streams out of the caller's write check.
- `currentAdmission` reads the member summary before the ownership summary. This order
  ensures that saved confirmations can be matched to earlier appointments. Keep up to
  256 member summaries with a combined limit of 8,192 confirmations, and eight ownership
  summaries with a combined limit of 16,384 changes. See the
  [summary rules](src/admission-summary.logic.ts).
- The [member role rules](src/member-role.logic.ts) apply appointments and confirmations
  in log order for both full and incremental reads. An appointment awaiting confirmation
  does not grant ownership.
- A retry is recovered only when the original request, actor and expected position match.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/people/ownership
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/ownership/test/current-admission.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/people/ownership/
```
