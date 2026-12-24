# Record identifier contract

## Accepted values

Import `isPublicationIdentifier` from `@opencrane/protocol-record-ids`.
The [implementation](src/record-id.ts) checks a string or a missing browser storage
entry with the [record pattern](../../../events/main/src/ids.ts).
The value must contain 1–200 ASCII letters, digits, underscores or hyphens.
A null value, whitespace, path separators and non-ASCII letters are refused.
The caller supplies the exact string. There is no trimming or decoding.

## Access

A positive result does not establish the record's existence or the caller's
permission to read it. Web decides how to handle a missing or invalid reference.
