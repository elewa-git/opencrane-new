# Catalogue agent contracts

## Caller

Pass one `InventoryCall` from `@opencrane/tools-discovery/types`.
The callback accepts only `server/discover` or `tools/list` and the optional
cursor for the next page. Bind the saved source, deadline and cancellation
signal in Gateway. Use the local [page approval](../../tools/catalogue-approval/README.robot.md)
before each remote request. Keep credentials and addresses out of the callback arguments.
Do not retry or append an event inside the agent.

## Reviewing a catalogue

Import `discoverInventory` from `@opencrane/agents-catalogue/discover`.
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

The [examples](test/inventory.test.ts) supply the exact JSON replies.
The [installation tests](../../../apps/server/test/tools/catalogue/mcp-discovery.test.ts)
verify that registration and delivery keep their independent checks.
