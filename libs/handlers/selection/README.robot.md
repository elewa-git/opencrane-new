# Worker selection

## Inputs

Import `dispatcherHandlerNames` from `@opencrane/handlers-selection/dispatcher`.
It returns a new list on each call. [Events](../../events/main/src/handlers.ts)
owns the queue names and the event types that trigger them.
[Ops](../../../apps/ops/src/worker.ts) supplies settings and the result of
opening the connection store. A supplied boolean takes precedence over the
presence of a file path. Blank and whitespace-only settings are absent.

## Order

Keep the default jobs and their order in sync with
[the independent examples](test/dispatcher-handlers.test.ts).
Append these optional jobs in order when each condition holds.

| Condition | Job |
| --- | --- |
| `PERSONAL_KEY_DIRECTORY` | `prepare-personal-key` |
| Connection cleanup available, defaulting to `CONNECTION_CUSTODY_FILE` | `cleanup-connection` |
| `MEMORY_KEY_DIRECTORY` | `cleanup-memory` |
| `BUDGET_SETTLEMENT_URL` | `settle-budget` |
| `GATEWAY_MAINTENANCE_URL` | `dream-memory` |
| `MCP_KUBE_NAMESPACE` | `stop-mcp-instance` |

The private addresses enable independent workers. The selection function
never contacts a service or reads a secret. Polling and subscription changes
belong to the [dispatcher](../main/README.robot.md).
