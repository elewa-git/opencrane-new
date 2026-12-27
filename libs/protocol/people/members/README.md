# Member accounts and directory

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Member accounts and directory

**Managing member accounts**

Accept an invitation → **Check account and role details** → Continue to the entry check

## What this is

People need to see their own account, and administrators need to know whether a role change
or removal was recorded. Those two views contain different details. These checks keep
private IDs and grants out of a member's own profile and make each saved change clear.

## Where it fits

The server checks access before sending details, and the website checks each reply before
displaying it.

[Server](../../../../apps/server/src/members/README.md) checks access before
sending details. The [website](../../../../apps/web/state/people/README.md)
checks replies before displaying them. [People](../../../people/main/README.md)
handles invitations and membership changes.
These [People contracts](../README.md) run in memory on both sides of HTTP.

```mermaid
flowchart LR
  web["Web<br/>Account and People"] -->|requests a page| server["Server<br/>member routes"]
  server -->|submits an invitation| people["People<br/>access checks"]
  web -.-> checks["Protocol People<br/>members"]
  server -.-> checks
  people -.-> checks
  checks -.-> fields["Events<br/>roles and IDs"]
  checks -.-> setup["Onboarding<br/>next page"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the invitation new or already accepted?"} -->|Yes| yesPath["Proceed to entry check"]
  decision -->|No| noPath["Entry does not proceed"]
```

- Name, verified email, provider and role can appear while groups are still loading.
- An assigned assistant alone does not mean a conversation can start.
- Seeing someone's name and changing their role require separate permissions.
- A role change carries the position the administrator saw, and a removal also checks the
  review revision.
- A removal receipt confirms when access ended, even while other records are updating.

## What it is responsible for

- Distinguish a saved change from the progress of updating the directory and permissions.
- Keep a member’s profile separate from the details available to an administrator.
- Check page sizes and search fields before the directory is read.
- Distinguish permission to view a name from permission to change a role.

## Processes it handles

**A member opens Account.** Web can show the signed-in person's name,
verified email, provider and role while groups are loading. The reply can
direct them to a survey or a saved persona. An assistant assignment alone
does not mean a conversation can start.

**An administrator changes access.** A role change carries the position the
administrator saw. [Removal](../removal/README.md) also checks the review
revision. The receipt confirms when access ended. Web can show that result
while it waits for other records to update.

**An invitee joins.** [Identity](../../identity/sessions/README.md) checks
sign-in. A new or previously accepted invitation can proceed to the
[entry check](../../agents/onboarding/README.md).

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-members
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/members/test
```

Read the default page request before asking for directory entries.

```ts
import { memberPageQuerySchema } from '@opencrane/protocol-people-members';

const page = memberPageQuerySchema.parse({});
```

## Where to read more

- [Reply fields](README.robot.md) gives the exact limits and progress rules.
- [Source](src/README.md) and [tests](test/README.md) describe the public checks.
- [Member API](../../../../docs/api/members.md) describes permission checks and routes.
