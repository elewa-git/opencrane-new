# Log redaction contracts

## Text and paths

Import `redactUrl` and `REDACTED_VALUE` from `@opencrane/observability-redaction`.
The marker is `[Redacted]`. Remove the first `?` or `#` and all following
text without parsing parameters or normalising the URL. This also covers
malformed URLs. For a missing Fastify route, preserve the space before
`not found` and both words. The message must start with `Route`, a space,
an uppercase method and a colon.

Replace the private parts of these paths with the displayed placeholders.

- `/api/conversations/:conversationId/history`
- `/api/members/:memberId/changes/:commandId`
- `/api/org/history/:auditId`

The [source](src/redact.ts) defines the precise path boundaries, including
trailing slashes. Plain text outside these rules can pass through unchanged.

## Field names

Import `isSensitiveFieldName` from `@opencrane/observability-redaction/names`.
The result tells the [log sanitiser](../sanitisation/src/sanitize.ts) whether to replace
the value. For the first comparison, ignore case, hyphens and underscores.
Fields ending in `authorization`, `cookie` or `cookies` always match.

For other names, look for the [sensitive parts](src/names.ts). These
include credentials, token names and database connection details. Keep a
numeric value under a name ending in `tokens`. The singular `token` still
matches. For references, keep a final word of `ref`, `id`, `name`, `count`
or `type`. Detect word boundaries before lower-casing the separate words.

Import `LogValue` and `LogFields` from `@opencrane/observability-redaction/types`.
These describe the values before the logger applies redaction. A field can
be absent. The logger handles malformed records, depth limits and database
errors before output.

## Verification

Use the [field and path examples](test/README.md). Check the final records
in the [logger tests](../main/test/README.md) and
[Server logging tests](../../../apps/server/test/process/logging.test.ts).
No collector or credentials are required by this package.
