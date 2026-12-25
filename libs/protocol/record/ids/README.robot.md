# Record identifier contract

## Accepted values

Import `isRecordId` from `@opencrane/protocol-record-ids`.
The [implementation](src/record-id.ts) checks a string, a missing query parameter
or an empty browser storage entry with the [record pattern](../../../events/fields/src/ids.ts).
The value must contain 1–200 ASCII letters, digits, underscores or hyphens.
Null, undefined, whitespace, path separators and non-ASCII letters are refused.
The caller supplies the exact string. There is no trimming or decoding.

## Access

A positive result does not establish the record's existence or the caller's
permission to read it. Web decides how to handle a missing or invalid reference.

## Verification

[Independent examples](test/record-id.test.ts) cover 1 and 200 characters,
reject 201 characters, and include missing and malformed values. Run
`nice -n 10 npx vitest run libs/protocol/record/ids/test` from the root.
