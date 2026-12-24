# Ownership records

## What this is

Check saved changes to the list of organisation owners.
An owner can appoint another member without giving up their own role.
The request and its confirmation are separate records. A new request on
its own gives the selected member no extra rights.

## Where it fits

These [People events](../README.md) belong to the [Record domain](../../../../docs/architecture/areas.md#record).
[People](../../../people/main/README.md) checks who may make a change.
An event writer and a worker rebuilding the member list use the same
checks here. They run in memory, without a database or a network call.

```mermaid
flowchart LR
  people["People<br/>appoint an owner"] -.-> records["Ownership<br/>check saved changes"]
  registry["Events<br/>register and replay"] -.-> records
  members["Projections<br/>rebuild the owner list"] -.-> records
  records -.-> fields["Event fields<br/>record identifiers"]
  records -.-> definitions["Definitions<br/>name and stream"]
  records -.-> zod["Zod<br/>validate the data"]
```

## What it is responsible for

- Check that the first saved list includes at least one owner.
- Identify the member an owner appointed and the owner who requested it.
- Link a confirmation to its appointment and identify an owner who stepped down.

## Processes it handles

**Appoint an owner.** The [confirmation worker](../../../people/main/src/membership/ownership/ownership-confirmation.ts)
checks that the member is still active. The confirmation on the member stream
names the original appointment.

**Rebuild the member list.** The [member projection](../../../projections/main/src/members.ts)
reads the appointment and its confirmation together. Older appointments
saved before confirmation was required keep their effect.

## How to run or test it

From the repository root, run
`nice -n 10 npx vitest run libs/events/people/ownership/test libs/protocol/people/ownership/test`
and `nice -n 10 npm run check:events`.

For example, read the appointment that a confirmation refers to.

```ts
import { ownershipConfirmedSchema } from '@opencrane/events-people-ownership';

const saved = { memberId: 'sam', appointmentId: 'appoint-sam' };
const confirmation = ownershipConfirmedSchema.parse(saved);
```

## Where to read more

Read the [record formats](README.robot.md), [source guide](src/README.md),
[test guide](test/README.md) and [ownership API](../../../../docs/api/ownership.md).
