# Lossless JSON contract

## Input

Import `losslessJson` from `@opencrane/events-json`. Supply one JSON value as
text. The reader rejects extra values, duplicate decoded field names, the keys
`__proto__` and `constructor`, unpaired surrogates and values deeper than 64
levels below the root. Invalid input throws before a digest is returned.

## Output

Import `JsonKind` and `JsonValue` from `@opencrane/events-json/types`.
The `kind` field distinguishes a decoded string, a number kept as text, a literal,
a map of object fields and an array of items. The map preserves arrival order.
For `lossless-json-v1`, the `canonical` text sorts keys by UTF-16 code unit,
re-encodes strings and removes insignificant whitespace. Array order, number
digits, exponents and signs remain intact.

The root `digest` uses [SHA-256](../digest/README.robot.md) over this UTF-8
text. This encoding differs from hashing a JavaScript object in insertion order.
The reader uses Zod to check decoded strings and opens no connections.

## Verification

The [reader tests](test/lossless-json.test.ts) compare saved digests, number
tokens, all escaped control characters and the nesting limit. They also
load both public packages in a fresh Node process.
