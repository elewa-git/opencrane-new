# Connection reference contract

## Accepted references

Import [secretRefSchema](src/secret-reference.ts) directly from
`@opencrane/events-connections/secret-reference`. Each `secretRef` starts
with `secret:` followed by one or more ASCII letters, digits, underscores
or hyphens. The schema rejects whitespace and preserves the input string.

## Caller checks

The schema checks spelling only. The caller checks whether the named
credential exists and whether a particular account may use it.
The [event tests](../../main/test/security-rules.test.ts) exercise the
field in saved connection and provider examples.
