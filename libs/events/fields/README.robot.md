# Field contracts

Import from `@opencrane/events-fields`. Its only entry is
[fields.ts](src/fields.ts). Nothing starts at import time beyond constructing
the four Zod schemas.

## Amounts and identifiers

`centsSchema` accepts safe, non-negative integers. It neither rounds values
nor converts euros. `id` accepts a non-empty string. For a record identifier
with a restricted alphabet use the [record ID schema](../main/src/ids.ts).

## Restricted text

`digestSchema` checks exactly 64 lower-case hexadecimal characters. It does
not calculate a hash. `reasonCodeSchema` requires a lower-case letter followed
by 1 to 63 lower-case letters, digits or underscores. The caller must still
check that the reason applies to that event.
