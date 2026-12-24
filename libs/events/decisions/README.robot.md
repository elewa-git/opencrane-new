# Decision record contract

## Imports

Import `DecisionEventType` directly from `@opencrane/events-decisions`.
The module has no runtime dependencies, settings or network access.

## Records

- `Recorded` identifies `decision.recorded`. An allow result alone does not prove a send.
- `ToolDispatchStarted` identifies `tool.dispatch_started`. It consumes the permit before sending.
- `ToolDispatchRecorded` identifies `tool.dispatch_recorded`. It is separate
  from the earlier `tool.dispatch_started` event.

## Decision fields

Use `DecisionRoute` for `model`, `mcp` or `egress` and `DecisionOutcome` for
`allow`, `ask` or `deny`. The [event schema](../main/src/data.ts) checks
both fields on replay. A pending approval cannot authorise a send.

## Compatibility

[Saved examples](test/decision-event.test.ts) compare the two exported names
with independent strings. The [event catalogue](../../../docs/architecture/events.md)
lists their consumers. Keep both the registry and readers compatible with old streams.
