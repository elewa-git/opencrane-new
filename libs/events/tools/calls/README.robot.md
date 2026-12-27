# Tool call contracts

## Identifiers

Import [isToolCallText](src/tool-call.ts) from `@opencrane/events-tools-calls/text`.
Accept 1 to 200 UTF-16 code units, including provider punctuation. Reject Unicode
control, format, surrogate, private-use and unassigned characters.
The Computer image copies this file alone with its package manifest and licence.
It loads no validators or network clients.

## Admission

Import `ToolAdmissionEventType.DispatchAdmitted` and `mcpDispatchAdmittedDataSchema`
from `@opencrane/events-tools-calls/dispatch`. Gateway writes the event. The
access check and projections recognise it without treating it as a policy change.
The saved `mcp.dispatch_admitted` record identifies a request, server, connection,
tool, revision, schema digest and generation. The registry uses that check even
when a caller has no separate evidence of sending the request.

## Starts and outcomes

Import `toolDispatchStartedDataSchema`, `toolCallFields`,
`toolDispatchRecordedDataSchema`, `ToolDispatchOutcome` and `ToolDispatchEvidence`
from [`@opencrane/events-tools-calls/dispatch`](src/tool-dispatch.ts).
A start binds a request UUID to a server, connection, generation, record digest
and review revision. The optional adapter is `remote_https`. Older starts have none.

A remote observation requires the decision ID and the same connection details.
Use `toolDispatchStartId(requestId)` from `@opencrane/events-tools-calls/dispatch`
when recording a start, releasing a credential and checking a result. Its value
must equal the request ID followed by `:tool-dispatch-started`.
The event envelope identifies the silo.

| Remote evidence | Required outcome |
| --- | --- |
| `adapter_response_received` | `responded` |
| `adapter_transport_uncertain` | `outcome_unknown` |
| `adapter_dispatch_refused` | `not_dispatched` |

Ordinary gateway evidence must omit the adapter details. A lost start reply
cannot establish that a request was refused before sending.

## Verification

The [registry tests](../../../../tests/events/tools/test/remote-dispatch.test.ts) compare the saved
values with independent examples. The [request tests](../../../protocol/tools/requests/test/call.test.ts)
check identifiers supplied by the agent.
