# Correcting and forgetting facts

See [the package guide](README.md) for the route from Web to the service.
Import each check from its own module under `@opencrane/protocol-memory-changes`.

## Target and access

[`/target`](src/target.ts) exports `memoryChangeTargetSchema`. It accepts
only a string `scopeId` and a `memoryId` that passes the record ID check.
[Memory changes](../../../memory/changes/README.robot.md) resolves the
scope and checks access before it reads the command body.

## Corrections

[`/correct`](src/correct.ts) exports `memoryCorrectionCommandSchema` for a member. It checks
`commandId`, `expectedRevision`, `text`, `kind`, `pinned` and `expiresAt`.
A correction uses the same [text limits](../save/README.robot.md) as a
new fact. Both corrections and removal use the
[revision field](../../../events/memory/records/src/memory.ts) from the saved
identity. Its value must be a positive safe integer.

Use `memoryAgentCorrectionCommandSchema` only for an assistant. It requires
`dependsOn`, even when the list is empty. A member cannot supply this field.
[`/types`](src/changes.types.ts) derives the request types from these checks.

## Removal

[`/forget`](src/forget.ts) exports `memoryForgetCommandSchema`. It accepts a command ID and
a positive integer `expectedRevision`. A [receipt](../receipts/README.robot.md)
distinguishes a saved removal from completed cleanup.

## Verification

[Request examples](test/memory-target.test.ts) cover both corrections,
the removal fields and malformed paths. [Input tests](../../../memory/write-admission/test/command-input.test.ts)
also cover an unreadable body.
