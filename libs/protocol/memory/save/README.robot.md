# New Memory command

See [Saving a Memory fact](README.md) for the workflow. Import `commandInput`
from `@opencrane/protocol-memory-save`. The [validator](src/save.ts)
checks a new fact. Import [`MemorySaveCommand`](src/save.types.ts) from
`@opencrane/protocol-memory-save/types` for the checked request.
Corrections and removal require an earlier revision.

## Text and references

[Text](../../../events/memory/text/src/memory-text.ts) must round trip through UTF-8
and contain 1 to 4,096 bytes. Tab and line feed are accepted. Other characters
below U+0020 are refused. The browser can check `commandInput.shape.text` alone.

A complete request needs `commandId`, `text`, `kind`, `pinned`, `expiresAt`,
`sources` and `dependsOn`. [Memory events](../../../events/memory/records/src/memory.ts)
define the kind, optional expiry represented by null, up to eight sources
and up to 32 earlier fact revisions. A new fact cannot include `expectedRevision`.

## Verification

Run the [command examples](test/save.test.ts) and
[Web drafts](../../../../apps/web/state/memory/save/memory-input.spec.ts).
