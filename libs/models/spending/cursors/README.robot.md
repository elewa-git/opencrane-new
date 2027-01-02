# Spending cursor contracts

## Public imports

Each subpath of `@opencrane/models-spending-cursors` exports `continuation`
and its own `SpendingRestart` error class. Import both for the same report.
The page reader and Server must recognise the same class. A parser error
stays attached to the restart as its cause. If a parser throws a non-error
value, the cause is an Error that keeps the original rejection in its own
cause field.

| Subpath | Prefix | Fields in the report digest, in order |
| --- | --- | --- |
| `/calls` | `spending-calls:` | Silo, paying group, assistant and UTC month |
| `/effects` | `spending-effects:` | Silo and permit |
| `/current` | `spending-current-effects:` | Silo and page size |

Each report passes its prefix, ordered fields and restart error to
[the same reader](src/spending-position.validator.ts). It checks the supplied
signature against the exact encoded position before decoding the fields.
Only `/current` requires the signature text to match the unpadded base64url
encoding exactly. Calls and recorded changes compare the decoded bytes.

Use `null` for absent optional filters. A page size change invalidates only
the current charges report. Queries follow the [Protocol contracts](../../../protocol/models/spending/README.robot.md).

## Position and access

The caller supplies the secret, silo and checked query. Without a continuation,
`after` is zero and `generation` is absent. To continue a report, `next` signs a
tuple of the report digest, non-negative projection generation and positive
last position. The value uses base64url text and a separate signature.

The [page reader](../pages/README.md)
compares the saved generation with the database. Server checks permission
again before returning a result or a restart. The cursor grants no access.
This package opens no connections and records no events.

## Verification

Run `nice -n 10 npx vitest run libs/models/spending/cursors/test` from the root.
The [route tests](../pages/README.robot.md#verification)
also check rebuilt tables, report changes and permission loss.
