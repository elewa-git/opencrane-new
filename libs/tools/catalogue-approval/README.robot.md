# Catalogue approval messages

## Read references

Import `catalogueReference`, `CatalogueOperation` and `catalogueReply` from
`@opencrane/tools-catalogue-approval/reference`. Use
`@opencrane/tools-catalogue-approval/reference.types` for the request, reply
and callback types. Neither message accepts fields outside its schema.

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

## Tests

Run the [wire examples](test/reference.test.ts) from the [package guide](README.md#how-to-run-or-test-it).
The examples pin both methods, both operations, both decisions and the
difference between a new registration and a later review.
