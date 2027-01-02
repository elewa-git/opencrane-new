# Decision record contract

## Imports

Import `DecisionEventType` and `approvalRequired` directly from `@opencrane/events-decisions`.
The module has no runtime dependencies, settings or network access.
Use `approvalRequired` for the reason recorded when the gateway must wait for a
person to approve the tool call. The corresponding outcome is `DecisionOutcome.Ask`.
Use `approvalUsed` for the reason on an allowed call that consumed its single-use
approval. Check the matching credential release and response separately.

## Records

- `Recorded` identifies `decision.recorded`. An allow result alone does not prove a send.
- `ToolDispatchStarted` identifies `tool.dispatch_started`. It consumes the permit before sending.
- `ToolDispatchRecorded` identifies `tool.dispatch_recorded`. It is separate
  from the earlier `tool.dispatch_started` event.

## Decision fields

Use `DecisionRoute` for `model`, `mcp` or `egress` and `DecisionOutcome` for
`allow`, `ask` or `deny`. Import [decisionRecordedDataSchema](src/decision-recorded.ts)
from `@opencrane/events-decisions/recorded` to check both fields on replay.
The optional call ID follows the [tool call rules](../tools/calls/README.robot.md).
An optional release follows the [credential checks](../tools/credentials/README.robot.md).
A pending approval cannot authorise a send.

## Registered changes

Import [decisionEvents and personalToolRequestSchema](src/decision-events.ts)
from `@opencrane/events-decisions/definitions`. A personal tool request needs
a request UUID, decision ID, digest of the calls and positive integer call count.
The registry follows that request with the dispatch start and decision examples.

## Compatibility

[Saved examples](test/decision-event.test.ts) compare the two exported names
with independent strings. The [event catalogue](../../../docs/architecture/events.md)
lists their consumers. Keep both the registry and readers compatible with old streams.
