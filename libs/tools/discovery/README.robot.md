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
the reader can return.
Check the internal request with `discoveryRequestSchema` from
`@opencrane/tools-discovery/validation`. A list can continue with a cursor
of one to 4,096 characters. A request for server details cannot supply one.
Use the [request versions](../../protocol/tools/requests/src/request.ts)
for the metadata, headers and reply.
[Isolation](../../isolation/main/README.robot.md#remote-https-requests)
checks the destination and the reply. Server also uses `maximumRequestBytes`
from `@opencrane/tools-discovery/remote` on the internal route. Requests are
at most 1 MiB and replies at most 4 MiB. Require UTF-8, the JSON-RPC version, the original string
identifier and an object result. Keep the exact number tokens in `resultJson`.

## Reviewing a catalogue

Import `discoverInventory` from `@opencrane/tools-discovery/inventory`.
Keep extra server and tool fields as [JSON values](../../protocol/json/README.md).
Check each tool separately so a single refusal cannot discard the other definitions.
The caller supplies a reader that returns the JSON for the requested result.
The reader checks the supported versions and server identity before requesting
up to ten pages of at most 100 definitions each. Count the lifetime from the
initial request and cap it at the five minutes permitted by
[`maxCatalogueLifetimeMs`](../../events/tools/catalogue/src/discovery.ts).
A shorter lifetime on any page takes precedence. Repeated cursors, duplicate
accepted names and incomplete pages refuse the entire request.

The discovery reply is limited to 64 KiB. Count accepted and rejected
definitions towards the 512 KiB total and limit each to 32 KiB. The full
snapshot must fit within 900 KiB. Keep the exact definition and its digest
for each accepted tool. A refusal carries the revision, the reason and a
name only if it passed `toolNameSchema` from `@opencrane/protocol-tools-requests/name`.
A supplied cost must be exactly zero, even when decoding a small exponent
would round it to zero.

## Verification

The [reply examples](test/remote.test.ts) check the original identifier,
exact amounts, duplicate keys and invalid UTF-8.

Run the [client tests](../../../apps/server/test/tools/catalogue/mcp-discovery.test.ts),
[declaration checks](../../../apps/server/test/tools/catalogue/review/tool-declarations.test.ts)
and [inventory tests](../../../apps/server/test/tools/catalogue/inventory.test.ts). The
[fixture](../../../tests/fixtures/demo-mcp/README.md) also calls the reader
against a locally served catalogue.
