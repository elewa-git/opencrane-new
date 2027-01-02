# Shared file failures

Import each value directly from `@opencrane/files/refusals`.
A refused request has a public message, a kind and an HTTP status.
Only a failed document check supplies the optional inspection reason.
Use `FileReplyStatus` for a file response without a result. Only the creator
can receive `not_found`. The `applying` reply means a recent upload still
needs to appear in the file list.
Use `FileRefusalKind` for a request refusal. Use `FileDependency` to identify an
outage in the object store, scanner or event store. Each outage has status 503. Preserve the
original error in the cause and keep it out of member replies.

## Refusals

[refusals.ts](src/refusals.ts) defines `FileRefusal` and `FileUnavailable`.
Use `FileRefusalKind.Conversation` for a request that cannot reveal whether a file exists.
Pass the result of the domain schema’s `safeParse` to `parseFileInput`. A
successful check returns the type selected by that schema. A failed check
keeps the Zod error as the cause of an invalid request.
Check that a caught value is an `Error` before using `isDependencyOutage`
to recognise a transport failure or an unavailable service.
[Server](../../../apps/server/src/files/README.robot.md) supplies the identity
and access check for the command.

## Retries

Return `FileRefusalKind.ReusedId` for the same upload key with different content or
a different source. A request with matching details can reuse its saved
receipt through [Submission](../submission/README.robot.md#retried-file-ids).
