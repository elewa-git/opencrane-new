# People and groups

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › People and groups

**Managing people and access**

Invite a person → **Review their groups and access** → Change membership or role

People join, change teams and leave, and their access has to keep up. Owners and admins come
here to find a member, see what they can use and make the change. Invited people also accept
their invitation here.

## What it is responsible for

- Search the directory, invite people and create local groups.
- Accept an invitation and open the next page after sign-in.
- Review the owners and appoint another owner or step down.
- Create a shared assistant for a group and choose its payer and permissions.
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
| [Invitations](invitations/README.md) | Accept an invitation with the signed-in account. |
| [Ownership](ownership/README.md) | Review appointments and changes to the owner list. |
| [Shared assistants](shared-assistants/README.md) | Create a group assistant and check the result. |
| [Elements](elements/README.md) | Display lists, find a member and prepare an invitation link. |
| [Group names and labels](../../../../state/people/group-wording.ts) | Format group and permission labels, check duplicate names and choose group IDs. |

## How it connects

Each screen passes actions to a store, and the server checks permission and records every
change.

[Page selection](../../README.md) chooses the screen under `/org/people`.
[Organisation navigation](../organisation/README.md) supplies the surrounding menu.

```mermaid
flowchart LR
  web["Website"] --> directory["Directory"]
  directory --> member["Member details"]
  directory --> group["Group details"]
  directory --> owners["Ownership"]
  group --> assistant["Shared assistants"]
  web --> invitation["Invitation link"]
  directory --> stores["Web state"]
  owners --> stores
  assistant --> stores
  invitation --> stores
  member --> stores
  group --> stores
  stores -.-> protocol["Protocol"]
  stores --> server["Server"]
```

Screens and search panels each own their [state](../../../../state/people/README.md).
They read signals and pass actions to a store that manages requests.
The stores and request helpers use the
[public contracts](../../../../../../libs/protocol/README.md) to check replies.
[Server](../../../../../server/README.md) checks permission and records each change.
If access ends, the screens clear protected names and ignore late replies.

### Business logic

```mermaid
flowchart TD
  decision{"Did the save reply arrive?"} -->|Yes| yesPath["Show the checked result"]
  decision -->|No| noPath["Check the original request"]
```

- The access at stake is shown before someone is removed from a local group.
- A person's role, groups and access appear before a role change or departure review.
- Owners can appoint another owner or step down.
- A shared assistant is created for a group, with a chosen payer and permissions.
- If a reply is lost, the original request is checked. That check must never create a second
  change.
- When access ends, protected names are cleared and late replies are ignored.

## How to run or test it

The [keyboard checks](test/README.md) verify how reviews return focus after Escape.

From the repository root, run the screens, request helpers and page selection together.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/people/**/*.spec.ts' \
  --include='../state/people/**/*.spec.ts' \
  --include='src/app/app.component.spec.ts'
```
