# Shared file failures

Import each value directly from `@opencrane/files/refusals`.
A refused request has a public message, a kind and an HTTP status.
Only a failed document check supplies the optional inspection reason.
Use `FileRefusalKind` for a request refusal. Use `FileDependency` to identify an
outage in the object store, scanner or event store. Each outage has status 503. Preserve the original error in the cause
and keep it out of member replies.

## Refusals

[refusals.ts](src/refusals.ts) defines `FileRefusal` and `FileUnavailable`.
Use `FileRefusalKind.Conversation` for a request that cannot reveal whether a file exists.
`parseFileInput` converts a Zod validation error to an invalid request.
`isDependencyOutage` recognises transport failures and unavailable services.
[Server](../../../apps/server/src/files/README.robot.md) supplies the identity
and access check for the command.

## Retries

Return `FileRefusalKind.ReusedId` for the same upload key with different content or
a different source. A request with matching details can reuse its saved
receipt through [Submission](../submission/README.robot.md#retried-file-ids).
