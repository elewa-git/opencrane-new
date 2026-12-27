# Ownership records

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [People events](../README.md) › Ownership records

**Appointing an organisation owner**

Owner selects a member → **Check the ownership record** → Confirm the appointment

## What this is

An organisation may need another owner while its current owner keeps their role. The
appointment is saved first and confirmed separately, so the history shows both stages. This
package checks those records, along with the first owner list and any owner stepping down.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the new appointment confirmed?"} -->|Yes| yesPath["Member becomes an owner"]
  decision -->|No| noPath["No extra rights yet"]
```

- A new appointment names the chosen member and the requesting owner, but grants no extra
  rights until it is confirmed.
- The confirmation worker checks that the member is still active, and the confirmation names
  the original appointment.
- Appointments saved before confirmation was required keep their effect.

## What it is responsible for

- Check that the first saved list includes at least one owner.
- Identify the member an owner appointed and the owner who requested it.
- Link a confirmation to its appointment and identify an owner who stepped down.

## Processes it handles

**Appoint an owner.** The [confirmation worker](../../../people/main/src/membership/ownership/ownership-confirmation.ts)
checks that the member is still active. The confirmation on the member stream
names the original appointment.

**Rebuild the member list.** The [member projection](../../../projections/people/members/src/members.ts)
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
