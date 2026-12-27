# Memory installation review

## What this is

Check saved installation reviews against the Memory tools supplied by OpenCrane.
A server that calls itself Memory cannot claim the review of the built-in tools.

## Where it fits

[Tool policy](../../main/src/tool-policy.ts) calls this part of
[Memory projections](../README.md) when rebuilding a server's history.
It compares the saved evidence in memory, without a database query,
network connection or separate worker.

```mermaid
flowchart LR
  policy["Tool policy"] -->|saved review and current catalogue| check["Installation review"]
  events["Memory definitions"] -->|shipped versions| check
  check -->|match or refusal| policy
```

## What it is responsible for

Check who saved the event and which server and account it covers.
Compare the tools, their order, their definitions and the saved choices.
The caller still checks whether publication is current and who can use the tools.

## Processes it handles

An older installation saved a review of Recall alone. A newer one reviewed
four tools. Both histories can be replayed. A change to a declaration or a
different choice for even one tool fails the comparison.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/projections-memory-installation
nice -n 10 npx vitest run --maxWorkers=1 libs/models/main/test/memory-policy.test.ts
```

Pass the policy at the time of the review and the parsed event fields.

```ts
import { isMemoryInstallationReview } from '@opencrane/projections-memory-installation/review';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import type { ToolPolicy } from '@opencrane/protocol/integrations';

type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

function acceptsReview(policy: ToolPolicy, event: EventEnvelope, review: Review)
{
  return isMemoryInstallationReview(policy, event, review);
}
```

## Where to read more

- [Source](src/README.md) explains what the comparison reads.
- [Contract](README.robot.md) records the exact matching rules.
- [Memory definitions](../../../events/main/src/memory-recall.ts) define the two lists.
