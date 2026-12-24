# Member access reviews

## What this is

Check the access a member has and what they would lose on departure.
An administrator needs to know how the person gained access, which grants
still work and where checks are incomplete. A recorded grant alone does
not tell the reviewer whether a tool is available.

## Where it fits

This [People](../README.md) package describes replies used by the
[member routes](../../../../apps/server/src/members/inventory-routes.ts)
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

## What it is responsible for

- Distinguish a recorded grant from the result of a current permission check.
- Keep the review time, positions and removal permission with a departure review.
- Reject private policy or account details in an explanation for a missing grant.

## Processes it handles

An administrator opens a member's record. Web checks the list of resources
and any missing checks before showing what would change on departure. The
[removal command](../../main/src/member-removal.types.ts) carries the reviewed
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
