# Field contracts

Import shared amounts, identifiers, digests and reason codes from
[`@opencrane/events-fields`](src/fields.ts). Import the text check directly
from [`@opencrane/events-fields/storage-safe-text`](src/storage-safe-text.ts).
Both modules construct Zod schemas in memory without loading the event registry.

## Request references

Use `requestReferenceSchema` to link a saved change to its request. It accepts
1 to 300 ASCII letters, digits, underscores, hyphens, dots or colons. A request
reference can contain a prefix that the narrower Computer record id would refuse.

## Budget records

Import `BudgetEventType` from `@opencrane/events-fields/budget`. The writer,
[registry](../budgets/records/src/budget-events.ts) and [replay](../../budgets/replay/README.md)
use the same event names. Use `budgetEventPrefix` when older saved types must still
advance the replay position. A recognised prefix alone does not authorise a payment.

## Budget scope

Import `BudgetScope` from `@opencrane/events-fields/budget`. A scope identifies
whose ceiling applies. The organisation (`global`) uses no second identifier.
A paying group (`paying_group`) or assistant (`assistant`) must name one.
The [Web editor](../../../apps/web/state/models/spending/README.md) offers
those choices through the [budget contract](../../protocol/models/budgets/README.robot.md#limits-and-choices).
Protocol validates the same names in limit requests and spending stops.
The browser never imports an event package directly.

## Text stored in PostgreSQL

`hasNoNul` rejects only U+0000 in a supplied string. Team and assistant names use this
predicate with their own length checks. It does not replace the stricter JSONB check.

`storageSafeTextSchema` rejects U+0000 and unpaired UTF-16 surrogates.
A valid surrogate pair passes unchanged. The schema preserves whitespace
and allows the empty string. Each caller sets its own length and content rules.
The [field tests](test/storage-safe-text.test.ts) check those character boundaries.
The [registry tests](../../../tests/events/registry/test/conversation-plaintext.test.ts) cover messages,
command previews, approval reviews and routine instructions.

## Amounts and identifiers

`centsSchema` accepts safe, non-negative integers. It neither rounds values
nor converts euros. `id` accepts a non-empty string. For a record identifier
with a restricted alphabet import the [record ID checks](src/ids.ts) from
`@opencrane/events-fields/ids`. The Computer uses `recordIdPattern` to check
upload references. `recordIdSchema` checks a string against the same pattern
when the API accepts a request. Both allow 1 to 200 ASCII letters, digits,
underscores or hyphens. Model IDs and chat route IDs have their own rules.

## Restricted text

`digestSchema` checks exactly 64 lower-case hexadecimal characters. It does
not calculate a hash. `reasonCodeSchema` requires a lower-case letter followed
by 1 to 63 lower-case letters, digits or underscores. The caller must still
check that the reason applies to that event.
