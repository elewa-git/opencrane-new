# Group membership

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Group membership

**Managing group membership**

Choose someone to add → **Check and save the change** → Confirm permissions caught up

## What this is

An administrator adding a colleague to a group needs to know when the change has really
taken effect. The new name can appear in the directory while permission checks are still
catching up. These checks cover the group list, the request and the receipt that shows
progress.

## Where it fits

The website checks each reply here before updating the screen, and the people service checks
the complete command before saving it.

The [People screen](../../../../apps/web/src/app/features/people/groups/README.md)
uses a [store](../../../../apps/web/state/people/groups/README.md) to ask for one
group. The [request code](../../../../apps/web/state/people/groups/requests/README.md)
checks the reply with this package before updating the screen. These checks run
in Web and Server. [People](../../../people/main/src/membership/groups/README.md)
checks the complete command before saving it. [Record receipts](../../record/receipts/README.md)
checks whether the directory and permissions have caught up. The checks use no database
or network.

```mermaid
flowchart LR
  web["apps/web<br/>People requests"] -.-> groups["Protocol People<br/>group checks"]
  groups -.-> fields["Event fields<br/>identifiers and names"]
  groups -.-> progress["Record receipts<br/>directory and permission updates"]
  groups -.-> source["Membership<br/>source of a group"]
  groups -.-> zod["Zod<br/>field checks"]
  web -->|reads or changes a group| server["apps/server<br/>group routes"]
  server -.-> people["libs/people<br/>group changes"]
  server -.-> groups
  people -.-> groups
```

### Business logic

- Creating a group is a separate request from adding or removing a member.
- A membership change takes its group from the request address, and the people service
  checks who is making the change.
- The screen reports success only after the saved change, directory and permissions are all
  confirmed.
- The original command identifier lets the website check progress on the same change.
- Replies claiming that membership opens private conversations or personal memory are
  rejected.

<details>
<summary>Technical details</summary>

Check the group directory, requests to change membership and receipts for those changes.
In [People](../README.md), an admin needs to see who belongs to a group and whether an edit has
taken effect. A saved membership change can appear in the directory while
permission checks are still catching up.

</details>

## What it is responsible for

- Describe group members, who manages each membership and the resources a group grants.
- Reject replies that claim membership exposes private conversations or personal memory.
- Share the name limit with the [directory form](../../../../apps/web/src/app/features/people/directory/README.md).
- Keep a request to create a group separate from an addition or removal.
- Check the saved change and the two updates before the screen reports success.

## Processes it handles

When an admin adds someone, Web sends the command and member identifiers.
The [route](../../../../apps/server/src/members/group-routes.ts) takes the group
from the path. [People](../../../people/main/src/membership/groups/README.md)
checks the actor and saves the change. Web can use the original command identifier
to check that both the directory and permissions reflect the change.

## How to run or test it

Run these commands from the repository root. They need no running services.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-groups
nice -n 10 npx vitest run libs/protocol/people/groups/test
```

For example, the request body leaves the group identifier in the path.

```ts
import { addMemberCommandSchema } from '@opencrane/protocol-people-groups';

const body = addMemberCommandSchema.parse({
  action: 'add', commandId: 'invite-lina', memberId: 'lina',
});
```

## Where to read more

- [Group routes](../../../../docs/api/groups.md) describe who may change membership.
- [Reply fields](README.robot.md) explain receipts and the two updates.
- [Source](src/README.md) and [tests](test/README.md) show which fields belong in a request.
