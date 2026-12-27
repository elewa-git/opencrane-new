# Preserving JSON values

## Accepted values

Import `messageJsonSchema` from `@opencrane/protocol-json`. It accepts
strings, booleans, null and numbers other than `NaN`. Parsing a large
exponent can produce infinity. The receiving field decides whether to
accept that number. Never use the JSON check in place of a money, sequence
or event check.

## Named messages

`messageObjectSchema` applies the same checks and requires an object at the top.
Computer uses it before reading Codex replies. A missing reply and a valid
empty message have different meanings.

## Containers

Accept dense arrays and plain objects with either a null prototype or the
standard object prototype. Check every own enumerable string key, including
`__proto__`. Return the same object. Do not rebuild it by copying fields.
Check a nested value with an explicit stack. Reject a reference to an
ancestor but accept a repeated object after leaving its first occurrence.

## Verification

The [field examples](test/message-json.test.ts) check repeated objects,
unusual keys, cycles, sparse arrays and number handling. The
[message tests](../connection/checks/test/message-fields.test.ts) also check a value
nested 10,000 levels deep and the order of event validation.
