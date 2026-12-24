# Group messages

A group belongs to the directory even while its permissions are still updating.

## What it is responsible for

Check member lists, requests to change a group and the status of a saved change.
Keep private conversations and personal memory outside the grants a group can give.

## Main files

[Groups](groups.ts) checks the read and write fields, the saved receipt and both updates.
[Command checks](group-command.ts) keep the group in the path for membership changes.
[Group types](groups.types.ts) derive the row and the complete command from these checks.

## How it connects

[Web](../../../../../apps/web/state/people/groups/requests/README.md) checks each request
and response. [Server](../../../../../apps/server/src/members/group-routes.ts)
supplies the path. [People](../../../../people/main/src/membership/groups/README.md)
checks the complete command and the viewer's permission separately.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-groups` at the root.
