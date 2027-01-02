# Catalogue approval messages

## Read references

Import `catalogueReference`, `CatalogueOperation` and `catalogueReply` from
`@opencrane/tools-catalogue-approval/reference`. Use
`@opencrane/tools-catalogue-approval/reference.types` for the request, reply
and callback types. `CatalogueJob` holds the fixed registration and revision.
`CheckCataloguePage` adds the local cancellation signal to the callback.
Neither message accepts fields outside its schema.

| Field | Required value |
| --- | --- |
| `requestId` | Fresh UUID v4 for this page only. |
| `operation` | `catalogue.install.v1` or `catalogue.refresh.v1`. |
| `method` | `server/discover` or `tools/list`. |
| `silo`, `serverId`, `registrationId` | [Record IDs](../../events/fields/src/ids.ts) for this silo, the remote service and its saved registration event. |
| `registrationSequence` | Positive integer position of that event. |
| `policyRevision` | Positive integer equal to the registration position for installation or greater for a refresh. |

## Reply

Echo every field above and require the boolean `approved`. A valid message
alone cannot grant access. The requester must match the complete reply to a
live request. Never include the locator, page cursor, headers, arguments,
account identifiers or credentials. This operation cannot grant permission
to call a tool or to check a key.

## Read-only decision

Only Approver imports `cataloguePermission` from
`@opencrane/tools-catalogue-approval/decision`. Bind the event store and
trusted silo before accepting a request. Each call checks the latest
[registration and tool policy](../catalogue-authority/src/catalogue-authority.ts)
using the stream summary. No decision appends an event or returns its data.
A failed read grants no permission. The check has a two-second deadline.

For each page, require the same registration event, stream, positions, silo
and remote server. Reject a refused registration, a pending startup review,
a hosted source and the built-in Memory server. Installation requires the
registration at the current stream position without any saved inventory.
Refresh requires a previous inventory, a connection ID and the `none` or
`personal` account mode. A changed revision ends the current attempt. A fresh
request can renew expired or unpublished evidence. Publication and permission
to use a tool are separate decisions.

Gateway remains responsible for the lease, cancellation and reply match.
The two-second limit also bounds the caller's wait for one page decision.

## Tests

Run the [wire examples](test/reference.test.ts) from the [package guide](README.md#how-to-run-or-test-it).
The examples pin both methods, both operations, both decisions and the
difference between a new registration and a later review.
The [decision tests](test/decision.test.ts) run against an isolated NATS
event store, including replacement and revocation between pages.
