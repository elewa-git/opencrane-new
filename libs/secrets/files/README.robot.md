# Private file contract

## Private files

Import `providerSecrets` from `@opencrane/secrets-files/provider-secrets`.
`providerSecrets(directory)` accepts a reference of the form
`secret:provider-` followed by 64 lower-case hexadecimal characters. Create
the directory with mode `0700` and temporary files with mode `0600`.
Link the completed file to its final name. If the destination already exists,
preserve it without comparing the stored key. The caller supplies a directory
on a filesystem that supports hard links.

## Missing paths

Use `missingFile` from `@opencrane/secrets-files/missing` when the absence of a
file has a specific meaning. Only `ENOENT` matches. A permission failure or a
damaged record cannot stand in for an absent record.

Import the `ProviderSecrets` type from `@opencrane/secrets-files/provider-secrets.types`.
Code that receives an existing file store needs no runtime import of the constructor.

Use [the reference contract](src/reference.ts) through `@opencrane/secrets-files/reference`.
`providerReference` formats the supplied name. `providerFilePath` validates the full
reference before removing its prefix. A connection event can contain other forms of
secret reference. They cannot name provider files.

## Ownership and removal

Callers choose the directory and reference. A successful save can also mean
another writer published that reference first. Never treat a saved file as proof
that an event was accepted. The caller must check saved history before removal.
Use `read` with the same reference and `remove` to unlink it. A second removal
succeeds without recreating the directory.

## Verification

The [tests](test/provider-secrets.test.ts) use temporary directories. One case
retries after the first write. The other verifies a complete retry can publish
before an earlier writer finishes.
