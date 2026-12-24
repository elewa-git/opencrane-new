# Spending cursor contracts

## Public imports

Each subpath of `@opencrane/models-spending-cursors` exports `continuation`
and its own `SpendingRestart` error class. Import both for the same report.
The page reader and Server must recognise the same class.

| Subpath | Prefix | Fields in the report digest, in order |
| --- | --- | --- |
| `/calls` | `spending-calls:` | Silo, paying group, assistant and UTC month |
| `/effects` | `spending-effects:` | Silo and permit |
| `/current` | `spending-current-effects:` | Silo and page size |

Use `null` for absent optional filters. A page size change invalidates only
the current charges report. Queries follow the [Protocol contracts](../../../protocol/main/README.robot.md#account-links-and-spending).

## Position and access

The caller supplies the secret, silo and checked query. Without a continuation,
`after` is zero and `generation` is absent. To continue a report, `next` signs a
tuple of the report digest, non-negative projection generation and positive
last position. The value uses base64url text and a separate signature.

Check the signature before parsing the saved position. The [page reader](../../main/src/budgets/accounting/README.md)
compares the saved generation with the database. Server checks permission
again before returning a result or a restart. The cursor grants no access.
This package opens no connections and records no events.

## Verification

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the root.
The [route tests](../../main/README.robot.md#spending-page-continuations)
also check rebuilt tables, report changes and permission loss.
