# Tool instance records

## Starting and stopping

Use `McpInstanceEventType`, `McpStopReason` and `mcpInstanceEvents` from
`@opencrane/events-tools-instances`. The stream subject is `mcp-instance-<instanceId>`.
The instance ID and workload digests use 64 lower-case hexadecimal characters.
`mcpInstanceStartSchema` requires positive startup access, installation and run
generations. The parser checks the silo and a deadline after the request time
by at most `maximumInstanceStartMs` (20 seconds).

`mcpInstanceStopSchema` checks the run number, start reference and expected
sequence. The human principal must match `requestedBy`. The command checks
the caller's right to act for the owner.

## Observing a run

Use `McpObservation` and `McpObservationReason` when checking recorded states.
`mcpInstanceObservedSchema` accepts a missing Pod only with the uncertain state.
`validMcpInstanceEvent` requires a system principal and command ID when an
observation specifies an expected sequence. Earlier observations can omit it.

## Verification

Use the [registry tests](../../../../tests/events/tools/test/mcp-instance.test.ts)
to check the access generation and writer. Run `nice -n 10 npm run lint:event-writers`
to verify the direct imports of event names.
