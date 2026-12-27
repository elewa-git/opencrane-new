# Remote tool checks

## Imports and execution

Import the approved tool, destination and outcome types from `@opencrane/tools-remote/exchange.types`.
Keep the account, permission and budget with the caller.
Use `remoteExchange` from `@opencrane/tools-remote/exchange` to select only
the checked destination, original bytes, network settings, tool name and
schema digest. This step neither releases a key nor opens a connection.
Call `forwardRemote` from `@opencrane/tools-remote/exchange` only after the
Gateway has consumed a matching permit and checked access. Supply the address
checked by Isolation and the original approved request bytes. The adapter builds
new headers and sends any released key only to that destination. A credential
requires finite limits in `RemoteNetwork.sendDeadline` so [Isolation](../../isolation/main/README.robot.md)
can withhold both headers and body until TLS verifies the peer in time. Calls
without a credential do not need this extra limit. The adapter waits for
the observation to be saved before returning a response. An uncertain exchange
must not trigger a second call.

Call `requireRemoteRevision` from `@opencrane/tools-remote/revision` before sending.
Call `requireRemoteReply` from `@opencrane/tools-remote/reply` with the received
buffer, content type, original JSON and optional credential. The caller owns
the permit, destination and dispatch evidence. The adapter limits a call to 30 seconds
and the response to 1 MiB.

## Revision

The saved discovery result must contain
`capabilities.experimental["io.opencrane/expectedRevision"]`.
Use the [same reader](../../events/tools/revisions/src/mcp-catalogue.ts) as catalogue refresh.
Reject a missing declaration, malformed JSON or a repeated key before sending.
A declaration alone cannot authorise a call.

## Response

Import `requestIdSchema` and `jsonRpcVersion` from `@opencrane/protocol-tools-requests/request`.
Accept an integer or a string up to 200 characters. A numeric string and a number
are different identifiers.

The JSON-RPC object must contain exactly three fields. Require version `2.0`,
the original identifier and one object named `result` or `error`. The
[JSON reader](../../events/json/src/lossless-json.ts) preserves number text and
rejects duplicate keys. Reject malformed replies before the computer can see them.

The [credential checks](../../secrets/main/src/custody/credential-patterns.ts)
cover individual and joined fields, object keys, text blocks, the encoded
reply and content type. For an echoed credential or a valid remote error,
return code `-32603` and message `Remote tool error`. Replace an unsafe ID with
`null`. Never log the credential, request or response.

## Verification

Run the [local tests](README.md#how-to-run-or-test-it). The
[dispatch tests](../../models/main/test/mcp-dispatch.test.ts) exercise remote
calls with a real gateway, including refusals and ambiguous results.
