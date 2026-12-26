# Organisation ownership events

Import the [checks and event definitions](src/ownership.ts) directly from
`@opencrane/events-people-ownership`. The [registry](../../main/src/registry.ts)
includes all four definitions. The checks reject extra fields and validate
each identifier with the [record ID schema](../../fields/src/ids.ts).

## Ownership stream

| Event | Saved fields | Reader |
| --- | --- | --- |
| `ownership.seeded` | `ownerIds` with at least one ID | `ownershipSeededSchema` |
| `ownership.transferred` | `memberId`, `transferredBy`, optional `awaitingConfirmation` | `ownershipTransferredSchema` |
| `ownership.stepped_down` | `memberId` | `ownershipSteppedDownSchema` |

`awaitingConfirmation` must be true when present. The absence of this field
identifies a legacy appointment. The owner requesting an appointment retains
their role. [People](../../../people/main/src/membership/ownership/ownership.ts)
checks that another active owner remains before allowing a step down.

## Member stream

`ownershipConfirmedSchema` checks `member.ownership_confirmed`. Its
`memberId` identifies the new owner. Its `appointmentId` is the event ID
of the matching appointment. The [ownership API](../../../../docs/api/ownership.md)
explains how confirmation and replay handle a member who has left.
