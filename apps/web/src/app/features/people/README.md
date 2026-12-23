# People and groups

Owners and admins open People & groups to find a member, review who can use a
resource and change membership. The directory links to the person or group being
reviewed so a refresh opens the same page.

## What it is responsible for

- Search the directory, invite people and create local groups.
- Show a person's role, groups and access before changing a role or reviewing a departure.
- Add people to local groups and show the access at stake before removing them.
- Keep the original request reference when a reply is lost. Checking the result
  must never create another change.

## Main files

| Folder or file | Purpose |
| --- | --- |
| [Directory](directory/README.md) | Switch between Members, Groups and Invitations. |
| [Members](members/README.md) | Review a person's details, role and departure. |
| [Groups](groups/README.md) | Manage the members of a single group. |
| [Elements](elements/README.md) | Display lists, find a member and prepare an invitation link. |
| [Group names and labels](../../../../state/people/group-wording.ts) | Format group and permission labels, check duplicate names and choose group IDs. |

## How it connects

[Page selection](../../README.md) chooses the screen under `/org/people`.
[Organisation navigation](../../organisation/README.md) supplies the surrounding menu.

```mermaid
flowchart LR
  web["Website"] --> directory["Directory"]
  directory --> member["Member details"]
  directory --> group["Group details"]
  directory --> server["Server"]
  member --> server
  group --> server
```

Screens and search panels each own their [state](../../../../state/people/README.md).
They read signals and pass actions to a store that manages requests.
The stores and request helpers use the
[public contracts](../../../../../../libs/protocol/README.md) to check replies.
[Server](../../../../../server/README.md) checks permission and records each change.
If access ends, the screens clear protected names and ignore late replies.

## How to run or test it

From the repository root, run the screens, request helpers and page selection together.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/**/*.spec.ts' \
  --include='../state/people/*.spec.ts' --include='src/app/people/*.spec.ts' \
  --include='src/app/app.spec.ts'
```
