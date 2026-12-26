# Tool approval requests

## What this is

Check which tool call a member is being asked to approve.
The request keeps the review and a digest of the arguments so a later
decision can refer to the same call.

## Where it fits

These [tool records](../README.md) describe the request before a member
decides. [Protocol](../../../protocol/tools/approvals/README.md) reads the fields
for an approval card. [Tool approvals](../../../tools/approvals/README.md)
reads a saved request before checking whether a retry is possible.

```mermaid
flowchart LR
  registry["Event registry"] -.-> request["Approval request"]
  protocol["Approval card"] -.-> request
  reader["Approval reader"] -.-> request
  request -.-> fields["Event fields"]
  request -.-> routine["Routine details"]
```

## What it is responsible for

- Match the request to the tool, assistant, requester, connection and conversation.
- Keep the reviewed text, its digest and the revision of the tool together.
- Check any saved Routine details as part of that same request.

## Processes it handles

When a call needs approval, a request records what the member may review.
The rules run in memory. A separate [decision](../approvals/README.md)
records the answer. The request alone grants no permission to run a tool.

## How to run or test it

Inspect the digest field used by a saved request.

```ts
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';

const fields = toolApprovalRequestedDataSchema.shape;
const checked = fields.argumentsDigest.parse('a'.repeat(64));
```

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-approval-requests
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/approvals/test
nice -n 10 npx vitest run --maxWorkers=1 tests/events/registry/test/security-rules.test.ts
```

## Where to read more

- [Request contracts](README.robot.md) lists the accepted fields and bounds.
- [Source guide](src/README.md) explains the two validators.
- [Approval records](../approvals/README.md) covers decisions, cancellations and use.
