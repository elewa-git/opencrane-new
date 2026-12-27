# Service log sanitisation contract

## Direct imports

Import `logCauseSchema`, `serviceLogCause`, `sanitizeLogFields` and
`sanitizeLogLine` from `@opencrane/observability-sanitisation`.
The [logger](../main/src/logger.ts) applies `sanitizeLogLine` after
serialisation. Callers choose the cause check appropriate to the log site.

## Fields and causes

Pass plain [log fields](../redaction/src/sanitize.types.ts) to `sanitizeLogFields`. The copy
keeps nested arrays and objects. The logger can omit undefined fields before
writing JSON. Check the values at each level with Zod. An object at depth 12
is replaced with `[Truncated]`, with the root at depth zero. An unsupported
value such as a symbol causes a single redaction marker for the whole record.
Apply the [field and address rules](../redaction/README.robot.md) after
serialisation, including child bindings and Error properties. The rules cover
conversation and organisation history, member change paths and Fastify messages.
PostgreSQL errors retain their SQLSTATE code and a fixed safe message. Their
message, stack, detail and context can quote private values, so none is emitted.
Use [logCauseSchema](src/sanitize.ts) for a caught error or other rejected value
before passing it to the shared logger as `err`. The check keeps the original
Error instance for Pino to record its type, message and stack. It also preserves
ordinary values and replaces unsupported causes, such as symbols, with the
redaction marker. Only the final log line has sensitive fields and URL queries
removed. Never send the intermediate value to a client or write it elsewhere.
Redaction is not permission to log secrets.
An invalid log line is replaced with a fixed error record instead of being emitted raw.

Use `serviceLogCause.parse(cause)` when passing a rejection directly to the
service logger's `err` field. Keep Pino's original output for non-JSON values.
Pino omits a function or symbol and writes a big integer as a number, which can
lose precision. As with `logCauseSchema`, only the final line is redacted.

## Final line

Expect one JSON value and a newline. An invalid line produces an error
record with level 50 and the current time. JSON numbers outside the safe
integer range can lose precision. Supply identifiers as strings.

## Verification

[Field and line tests](test/README.md) use independent values for the
redaction and truncation markers. [Cause tests](../main/test/cause.test.ts)
compare actual Pino output with and without the cause check.
