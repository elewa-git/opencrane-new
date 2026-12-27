# Model Membership and Ownership Fixtures

[Model Membership and Ownership Fixtures](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-members-fixture` | [test/members.ts](test/members.ts) |
| `@opencrane/models-members-fixture/ownership` | [test/ownership-migration.ts](test/ownership-migration.ts) |

## Contract

- Records membership events via JetStream helpers (`joinMembers` and `joinOwners`) alongside
  local projection database setup.
- Use `competeWithOwnershipSeed` and `watchOwnershipWaits` to append an intervening write while
  an ownership seed waits on its scan.

## Verification

```sh
nice -n 10 npm run typecheck -w tests/fixtures/models-members
```
