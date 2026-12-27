# Group messages

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Group membership](../README.md) › Group messages

**Managing group membership**

Submit a membership change → **Check the group message** → Follow both updates

A group can appear in the directory while its permissions are still updating. These files
describe the member list, the requests that change it and the receipt for a saved change.
They also keep private conversations and personal memory outside anything a group can grant.

## What it is responsible for

Check member lists, requests to change a group and the status of a saved change.
Keep private conversations and personal memory outside the grants a group can give.

## Main files

[Groups](groups.ts) checks the read and write fields, the saved receipt and both updates.
[Command checks](group-command.ts) keep the group in the path for membership changes.
[Group types](groups.types.ts) derive the row and the complete command from these checks.

## How it connects

The website checks its requests and replies here, while the people service checks the
complete command and the viewer's permission separately.

[Web](../../../../../apps/web/state/people/groups/requests/README.md) checks each request
and response. [Server](../../../../../apps/server/src/members/group-routes.ts)
supplies the path. [People](../../../../people/main/src/membership/groups/README.md)
checks the complete command and the viewer's permission separately.

### Business logic

- A membership change takes its group from the request address, so the message itself cannot
  choose another group.
- A receipt tracks the directory update and the permission update separately.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-groups` at the root.
