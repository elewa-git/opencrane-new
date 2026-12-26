# Hosted instance refusals

## Import

Import `McpInstanceRefused` and `McpInstanceRefusal` from
`@opencrane/tools-instances-results/refusal`. The same class must reach
the checked operation and the route for the `instanceof` check to work.

## Saved changes

Import `McpInstanceOutcome` from `@opencrane/tools-instances-results/outcome`.
The value `applied` confirms the matching change. The wire value `unknown`
leaves it unconfirmed. Neither value grants access to the underlying run.

## Caller behaviour

A `reference` refusal hides a missing or inaccessible run. A `conflict`
indicates a changed worker, command or revision. A
`profile_or_admission_unavailable` refusal may disclose only that public
reason. Never return the diagnostic message to a client.

[Command and report checks](../main/src/README.md)
own the authorisation and concurrency checks. No entry point here can read
the event log, register a worker or start a workload.

## Verification

Run the [route checks](README.md#how-to-run-or-test-it) and
[worker tests](../../../../apps/server/test/tools/installation/mcp-instance-worker.test.ts).
