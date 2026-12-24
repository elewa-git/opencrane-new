# Field contracts

Import shared amounts, identifiers, digests and reason codes from
[`@opencrane/events-fields`](src/fields.ts). Import the text check directly
from [`@opencrane/events-fields/storage-safe-text`](src/storage-safe-text.ts).
Both modules construct Zod schemas in memory without loading the event registry.

## Budget scope

Import `BudgetScope` from `@opencrane/events-fields/budget`. A scope identifies
whose ceiling applies. The organisation (`global`) uses no second identifier.
A paying group (`paying_group`) or assistant (`assistant`) must name one.
The [Web editor](../../../apps/web/state/models/spending/README.md) offers
those choices. The [Protocol checks](../../protocol/models/budgets/README.robot.md#limits-and-choices)
read them in a limit request or spending stop. The module has no imports,
so a browser can display a payer name without loading Zod or the registry.

## Text stored in PostgreSQL

`hasNoNul` rejects only U+0000 in a supplied string. Team and assistant names use this
predicate with their own length checks. It does not replace the stricter JSONB check.

`storageSafeTextSchema` rejects U+0000 and unpaired UTF-16 surrogates.
A valid surrogate pair passes unchanged. The schema preserves whitespace
and allows the empty string. Each caller sets its own length and content rules.
The [field tests](test/storage-safe-text.test.ts) check those character boundaries.
The [registry tests](../main/test/conversation-plaintext.test.ts) cover messages,
command previews, approval reviews and routine instructions.

## Amounts and identifiers

`centsSchema` accepts safe, non-negative integers. It neither rounds values
nor converts euros. `id` accepts a non-empty string. For a record identifier
with a restricted alphabet use the [record ID schema](../main/src/ids.ts).

## Restricted text

`digestSchema` checks exactly 64 lower-case hexadecimal characters. It does
not calculate a hash. `reasonCodeSchema` requires a lower-case letter followed
by 1 to 63 lower-case letters, digits or underscores. The caller must still
check that the reason applies to that event.
