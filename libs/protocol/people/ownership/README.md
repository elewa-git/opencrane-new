# Ownership messages

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Ownership messages

**Changing who owns an organisation**

Review the current owners → **Check the ownership request and reply** → Wait for confirmation and permission updates

## What this is

An organisation needs a clear record of who its owners are, even while an appointment is
still waiting for the new owner to confirm it. These checks cover appointments, step-downs
and the owner list in People. They tell the website which step a reply describes.

## Where it fits

The website uses these checks before it sends an ownership request and again when it reads
the reply, while People authorises and saves the change.

[Web](../../../../apps/web/state/people/ownership/ownership-api.ts) uses this part
of [Protocol](../../README.md) to check commands before sending them and
to read replies. [Server](../../../../apps/server/src/members/ownership-routes.ts)
asks [People](../../../people/README.md) to authorise the change and save
it in the event log. [Membership records](../../../events/people/membership/README.md)
define the roles. [Record receipts](../../record/receipts/README.md) checks how
far the list and permissions have caught up. These checks run in Web and require
no database.

```mermaid
flowchart LR
  web["Web<br/>ownership requests"] -->|submits a change or checks its status| server["Server<br/>ownership routes"]
  server -.-> people["People<br/>permission and recording"]
  web -.-> checks["Protocol<br/>ownership messages"]
  checks -.-> roles["Membership<br/>owner and admin roles"]
  checks -.-> progress["Record receipts<br/>list and permission updates"]
  checks -.-> events["Events<br/>saved appointment fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the receipt complete?"} -->|Yes| yesPath["Show the recorded step"]
  decision -->|No| noPath["Leave the change unconfirmed"]
```

- An appointment must name a proposed successor, while a step-down must leave the successor
  out.
- Every request carries the position of the owner list the person reviewed.
- Confirmation by the new owner and updates to permissions are tracked as separate steps.
- If a reply is lost, the website checks the original command ID to find out what happened.
- An incomplete receipt cannot confirm a change.

## What it is responsible for

- Check the owner list and the position of the last change.
- Require a proposed successor for an appointment.
- Match the saved details to the kind of change the owner requested.
- Keep confirmation by the new owner separate from updates to permissions.

## Processes it handles

An owner reviews an appointment against the current list. Web sends its
position with the member and command IDs. If the reply is lost, Web checks
the original command ID. An incomplete receipt cannot confirm the change.

## How to run or test it

Run the [receipt checks](test/ownership.test.ts) from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-ownership
nice -n 10 npx vitest run libs/protocol/people/ownership/test
```

A step-down needs the sequence the person reviewed and no successor.

```ts
import { OwnershipAction, ownershipCommandSchema } from '@opencrane/protocol-people-ownership';

const command = ownershipCommandSchema.parse({
  action: OwnershipAction.StepDown,
  commandId: 'owner-request',
  expectedSequence: 8,
});
```

## Where to read more

- [Commands and receipts](README.robot.md) lists the fields and status route.
- [People messages](../README.md) explains how directory replies fit in.
- [Owner review](../../../../apps/web/src/app/features/people/ownership/README.md) shows the steps a person can take.
