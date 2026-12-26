# WebSocket connection checks

See [the package guide](README.md) for the responsibilities of Server and
the client. Import the [validators](src/checks.ts) directly from
`@opencrane/protocol-connection-checks`. Import the corresponding
[types](src/checks.types.ts) from `@opencrane/protocol-connection-checks/types`.
`SocketCheckType` supplies the names for greetings, errors, event requests
and validation replies. Each message rejects fields outside its definition.

## Greeting and error

The client sends `hello` with a non-empty `text` field. Server echoes the text
and adds `echoedAt`, an ISO date and time that includes a UTC offset or `Z`.
An `error` reply contains a non-empty `message`.

## Event validation

A `validateEvent` request contains an `event`. The [JSON check](../../json/README.robot.md)
preserves the original value for the registry. Server checks the catalogue
entry and returns `eventValidationResult` with boolean `valid` and optional
string `reason`. This check never appends an event.

## Verification

[Message examples](test/checks.test.ts) cover both directions.
[JSON field checks](../../main/test/message-fields.test.ts) confirm that the
registry sees nested data. The [proxy tests](../../../../apps/server/test/computers/viewing/delivery/live-view-proxy.test.ts)
send a greeting through both development proxies.
