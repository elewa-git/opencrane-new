# Remote tool checks

## Imports and execution

Import the approved tool, destination and outcome types from `@opencrane/tools-remote/exchange.types`.
Keep the account, permission and budget with the caller.
Use `remoteExchange` from `@opencrane/tools-remote/exchange` to select only
the checked destination, original bytes, network settings, tool name and
schema digest. This step neither releases a key nor opens a connection.
After Gateway has consumed a matching permit and checked access, use the
[exchange](src/exchange.ts) that matches the account.

- For a request without a key, call `forwardRemote` with the approved exchange,
  the response and the callback for saving the result.
- For a personal account, [Models](../credentials/broker/src/personal-mcp-dispatch.ts)
  binds the callback after admission. Only the final broker callback calls
  `forwardPersonal`. Supply a `PersonalDelivery` and pass the released value
  and the broker's time limits separately. Keep the key out of the delivery
  and the recorded outcome.

Apply the earliest permit, access and transport limits.
[Isolation](../../isolation/README.robot.md)
withholds the headers and body until TLS verifies the peer in time. A credential
requires finite limits in `RemoteNetwork.sendDeadline`. Cancel a pending send
on client disconnect or earlier cancellation. Once sent, keep waiting for the
reply under the normal response timeout. Save the observation before returning
the response. An uncertain exchange must not trigger a second call.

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

The [credential checks](../../secrets/redaction/src/credential-patterns.ts)
cover individual and joined fields, object keys, text blocks, the encoded
reply and content type. For an echoed credential or a valid remote error,
return code `-32603` and message `Remote tool error`. Replace an unsafe ID with
`null`. Never log the credential, request or response.

## Verification

Run the [local tests](README.md#how-to-run-or-test-it). The
[personal call tests](../../../tests/integration/models/mcp/test/mcp-personal-deadline.test.ts) match
one result to the original start for both a response and a lost reply. The
[dispatch tests](../../../tests/integration/models/mcp/test/mcp-dispatch.test.ts) exercise remote
calls with a real gateway, including refusals and ambiguous results.
