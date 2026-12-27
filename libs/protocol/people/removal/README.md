# Member removal request

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about people](../README.md) › Member removal request

**Removing a member from an organisation**

Review the member's departure → **Check the removal request** → Confirm permission and record the removal

## What this is

Removing someone should act on the membership an administrator has just reviewed. This guide
covers the request sent after that review. It ties the removal to the reviewed details and
takes the member's ID from the request address alone.

## Where it fits

The member page uses this format to send the request, and People checks its fields before
looking at access and the review.

The [member page](../../../../apps/web/state/people/members/README.md)
uses the command type when it sends a request to Server.
[People](../../../people/main/src/membership/removal.ts) checks the fields
before checking access and matching them to a review.
The [People contracts](../README.md) run in memory. They never read member records.

```mermaid
flowchart LR
  web["Web<br/>member page"] -->|submits review| server["Server"]
  server -->|asks to remove a member| people["People<br/>checks access"]
  web -.-> command["Protocol People<br/>removal request"]
  people -.-> command
  command -.-> ids["Events Fields<br/>record ID"]
```

### Business logic

- The request must include both the membership position and the review revision.
- A command ID lets People recognise a repeated request.
- Any extra field is rejected, including a second member ID in the body.
- A well-formed request can still be refused if the administrator has lost permission or the
  review has changed.

## What it is responsible for

- Check the command ID used to recognise a repeated request.
- Require the membership position and review revision together.
- Reject extra fields, including another member ID.

## Processes it handles

An administrator reads a [departure review](../inventory/README.md).
Web sends the fields from that review. A valid request can still be refused
if the administrator no longer has permission or the review has changed.
People checks those conditions before recording the removal in the event log.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-people-removal
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/removal/test
```

Check a request against an example revision.

```ts
import { memberRemovalCommandSchema } from '@opencrane/protocol-people-removal';

const reviewRevision = 'a'.repeat(64);
const command = { commandId: 'remove-1', expectedSequence: 4, reviewRevision };
const checked = memberRemovalCommandSchema.parse(command);
```

## Where to read more

- [Request fields](README.robot.md) gives the exact limits and retry rules.
- [Source](src/README.md) describes the validator and its type.
- [Tests](test/README.md) lists the examples that must pass or fail.
