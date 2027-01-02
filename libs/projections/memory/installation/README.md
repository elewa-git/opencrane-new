# Memory installation review

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Memory projections](../README.md) › Memory installation review

**Setting up built-in Memory**

Save the installation review → **Compare it with shipped tools** → Rebuild the tool policy

## What this is

Any tool server could call itself Memory, so its name alone proves nothing. This check
compares a saved installation review with the tools OpenCrane actually supplied. An outside
server cannot pass off the review of the built-in tools as its own.

## Where it fits

The tool policy supplies the saved review and current catalogue, then uses the match or
refusal while rebuilding the server's history.

[Tool policy](../../tools/policy/src/tool-review.logic.ts) calls this part of
[Memory projections](../README.md) when rebuilding a server's history.
It compares the saved evidence in memory, without a database query,
network connection or separate worker.

```mermaid
flowchart LR
  policy["Tool policy"] -->|saved review and current catalogue| check["Installation review"]
  events["Memory definitions"] -->|shipped versions| check
  check -->|match or refusal| policy
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the review match a shipped list?"} -->|Yes| yesPath["Accept the saved review"]
  decision -->|No| noPath["Refuse the saved review"]
```

- The review must come from the expected installer and cover the correct server and account.
- Tools, their order, their definitions and the saved choices must all match a shipped list.
  One changed declaration or choice causes a refusal.
- Older histories that reviewed Recall alone and newer ones that reviewed four tools can
  both be replayed.
- A match does not settle access, so the caller still checks whether publication is current
  and who can use the tools.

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
nice -n 10 npx vitest run --maxWorkers=1 tests/integration/models/memory/test/memory-policy.test.ts
```

Pass the policy at the time of the review and the parsed event fields.

```ts
import { isMemoryInstallationReview } from '@opencrane/projections-memory-installation/review';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

function acceptsReview(policy: ToolPolicy, event: EventEnvelope, review: Review)
{
  return isMemoryInstallationReview(policy, event, review);
}
```

## Where to read more

- [Source](src/README.md) explains what the comparison reads.
- [Contract](README.robot.md) records the exact matching rules.
- [Memory definitions](../../../events/memory/catalogue/src/memory-recall.ts) define the two lists.
