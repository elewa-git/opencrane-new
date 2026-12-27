# Discovery contracts

## Requests

Import `remoteRequest` from `@opencrane/tools-discovery/remote`.
The adapter uses `RemoteReply.Discovery` and `RemoteNetwork` from
`@opencrane/isolation/network/remote-https.types`.
Issue only `server/discover`
and `tools/list`. Pass an undefined cursor for the first page.
Use `InventoryMethod` from `@opencrane/protocol-tools-requests/inventory`.
Check the reply against `completeReply` and `CacheScope` from the same module.
`InventoryFailure` from `@opencrane/tools-discovery/types` lists the failures
the reader can return. Its protocol refusal uses `RemoteRefusal.Protocol`
from `@opencrane/events-egress`.
Check the internal request with `discoveryRequestSchema` from
`@opencrane/tools-discovery/validation`. A list can continue with a cursor
of one to 4,096 characters. A request for server details cannot supply one.
Use the [request versions](../../protocol/tools/requests/src/request.ts)
for the metadata, headers and reply.
[Isolation](../../isolation/main/README.robot.md#remote-https-requests)
checks the destination and the reply. Gateway also uses `maximumRequestBytes`
from `@opencrane/tools-discovery/remote` on the internal route. Requests are
at most 1 MiB and replies at most 4 MiB. Require UTF-8, the JSON-RPC version, the original string
identifier and an object result. Keep the exact number tokens in `resultJson`.

## Reviewing a catalogue

The [catalogue agent](../../agents/catalogue/README.robot.md) owns pagination,
expiry, size limits and duplicate names. It imports `_originalDefinitions` and
`_validateTool` from `@opencrane/tools-discovery/definitions` to keep the original
numbers and check each tool separately. A supplied cost must be exactly zero,
even when an ordinary JSON parser would round a small exponent down to zero.
Check each supplied name using `toolNameSchema` from
`@opencrane/protocol-tools-requests/name` before showing it in a refusal.

## Verification

The [reply examples](test/remote.test.ts) check the original identifier,
exact amounts, duplicate keys and invalid UTF-8.

Run the [client tests](../../../apps/server/test/tools/catalogue/mcp-discovery.test.ts),
[declaration checks](../../../apps/server/test/tools/catalogue/review/tool-declarations.test.ts)
and [inventory tests](../../../libs/agents/catalogue/test/inventory.test.ts). The
[fixture](../../../tests/fixtures/demo-mcp/README.md) also calls the reader
against a locally served catalogue.
