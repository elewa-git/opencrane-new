# Log fixture contract

## One destination per test

Import `memorySink` from `@opencrane/logging-fixture`. It returns a
`stream` with a synchronous `write(string)` method, plus `text()` and
`lines()`. The stream matches the [logger destination](../../../libs/observability/main/src/service-logger.types.ts).
Each call to `memorySink()` creates an independent buffer. No method clears it.

Use `text()` to read the concatenated writes without changing whitespace
or line endings. Use `lines()` for a fresh array of records in write order.
That method skips empty lines and accepts a complete last record without a
trailing newline. An incomplete last record throws. Finish all writes first.

## Parsing

Import `parseLogLine` from `@opencrane/logging-fixture/record` for an
individual line. `JSON.parse` checks its syntax. Zod checks that the root
is an object. Keep own properties such as `__proto__` and `constructor` when
reading nested JSON. An array or scalar at the root fails the check.

## Consumers and packaging

[Server](../../../apps/server/test/conversations/access/chat-context-failure.test.ts)
checks errors during a connection. [Ops](../../../apps/ops/test/routine-leadership.test.ts)
checks the messages from a worker that loses access to its database.
[Observability](../../../libs/observability/main/test/recording-logger.ts)
provides the real service logger with this destination.

Consumers declare the fixture as a development dependency. The
[application build](../../../infra/package/Dockerfile) excludes test source
and prunes development links. The [image check](../../../infra/package/image-layers.test.py)
rejects the fixture directory and its npm link in every shipped layer.
