# Saved digest formats

## Inputs and encoding

Import `sha256Hex`, `sha256HexOfJson` and `hash` from `@opencrane/events-digest`.
Import `JsonDigestInput` from `@opencrane/events-digest/types`. It describes the
top-level JSON scalar or container supplied by a caller. Each caller remains
responsible for checking the fields of its command or receipt.
`sha256Hex` accepts a UTF-8 string or a `Uint8Array` and returns 64 lowercase
hexadecimal characters. Only the supplied byte range contributes to the result.
`hash` accepts a string and adds the `sha256:` prefix that deployment receipts use.

`sha256HexOfJson` hashes `JSON.stringify(value)`. Preserve JavaScript property
order, omitted fields and string escaping. A JavaScript caller passing `undefined`
or a bigint at the top level receives a `TypeError`. The digest cannot replace
a signature check or the caller’s domain validator.

## Packaging

Use the Node crypto implementation in services and the Computer. The
[image recipe](../../../apps/computer/Dockerfile) copies the module, manifest and
licence and links the package under `/app/node_modules/@opencrane`. This module
does not need a database, settings, Zod or the event registry.

## Verification

The [compatibility tests](test/digest.test.ts) cover the published SHA-256 vector
for `abc`, byte ranges, Unicode, nested objects, failure cases and command prefixes.
The [runtime test](../../../apps/computer/test/installation/record-id-runtime.test.ts)
loads only the event files copied by the image recipe.
