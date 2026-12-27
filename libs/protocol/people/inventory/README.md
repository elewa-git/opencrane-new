# Member access reviews

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Member access reviews

**Reviewing a member's access**

Open the member's record → **Review access and gaps** → Confirm the removal

## What this is

Before removing someone, an administrator needs to see what access that person has and what
they would lose. A recorded grant may no longer work, and some checks may be incomplete.
This review shows how access was gained, what still works and what remains unknown.

## Where it fits

The people service prepares the review, and the tools service explains access to a
particular tool. The member page checks these replies before showing what would change on
departure.

This [People](../README.md) package describes replies used by the
[member routes](../../../../apps/server/src/members/directory/inventory-routes.ts)
and the [member page](../../../../apps/web/state/people/members/README.md).
[People](../../../people/main/src/membership/inventory/README.md) prepares
the access review. [Tools](../../../tools/catalogue/src/policy/tool-explanation.ts)
explains a particular tool. [Grants](../../../events/grants/README.md) names
the ways a person can receive access. These checks run in memory on either side of HTTP.

```mermaid
flowchart LR
  people["libs/people<br/>access reviews"] -.-> checks["Protocol People<br/>member access"]
  tools["libs/tools<br/>tool explanations"] -.-> checks
  web["apps/web<br/>member page"] -->|requests a review| server["apps/server<br/>member routes"]
  server -.-> checks
  web -.-> checks
  checks -.-> grants["Events Grants<br/>sources of access"]
  checks -.-> zod["Zod<br/>field checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do the reviewed positions still match?"} -->|Yes| yesPath["Removal can continue"]
  decision -->|No| noPath["Removal needs a fresh review"]
```

- A recorded grant and the result of a current permission check are shown as separate facts.
- Any missing checks are shown to the administrator alongside the review.
- The departure review keeps its time, positions and removal permission.
- The server checks the reviewed positions again before removing the member.
- An explanation for a missing grant is rejected if it reveals private policy or account
  details.

## What it is responsible for

- Distinguish a recorded grant from the result of a current permission check.
- Keep the review time, positions and removal permission with a departure review.
- Reject private policy or account details in an explanation for a missing grant.

## Processes it handles

An administrator opens a member's record. Web checks the list of resources
and any missing checks before showing what would change on departure. The
[removal command](../removal/README.md) carries the reviewed
positions so Server can check them again before removing the member.

## How to run or test it

Run these commands from the repository root. Neither needs a running installation.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-inventory
nice -n 10 npx vitest run libs/protocol/people/inventory/test
```

For example, an empty list can still be a complete review.

```ts
import { memberAccessSchema } from '@opencrane/protocol-people-inventory';

const page = memberAccessSchema.parse({
  checkedAt: '2026-11-19T14:03:00Z', complete: true, unavailableSections: [], rows: [],
});
```

## Where to read more

- [Reply fields](README.robot.md) describes incomplete checks and limits.
- [Implementation](src/README.md) and [examples](test/README.md) show which details can be shared.
- [Member API](../../../../docs/api/members.md) describes the server's access checks.
