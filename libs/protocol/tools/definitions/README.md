# Saved tool definitions

## What this is

Check saved tool definitions before an admin reviews a changed catalogue.
For example, an input that used to accept any value may now reject every
value. Removing that input altogether is a different change.

## Where it fits

This [Tools](../README.md) package runs in the browser. The
[Web comparison](../../../../apps/web/state/tools/comparison/tool-changes.ts) reads the
saved definitions in a [tool policy reply](../../main/src/integrations.ts)
and shows an admin which fields changed. The check runs in memory and
needs no access to a tool server.

```mermaid
flowchart LR
  review["Web<br/>catalogue review"] -.-> definitions["Protocol<br/>saved tool checks"]
  review -.-> policy["Protocol<br/>policy reply"]
  definitions -.-> zod["Zod<br/>JSON checks"]
```

## What it is responsible for

- Require a tool name and a description of its inputs.
- Keep field rules that explicitly accept or refuse every value.
- Preserve additional JSON for the full review.
- Reject malformed fields before Web compares the two revisions.

## Processes it handles

When an admin opens a change, Web checks both saved definitions. A valid
definition without named properties has no named fields to compare. An
unreadable field prevents review. Web checks that the saved name matches
the selected tool before showing the differences.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-definitions
nice -n 10 npx vitest run libs/protocol/tools/definitions/test
```

Here the saved rule refuses every value for the old input.

```ts
import { toolReviewDefinitionSchema } from '@opencrane/protocol-tools-definitions';

const inputSchema = { properties: { oldInput: false } };
const saved = toolReviewDefinitionSchema.parse({ name: 'list', inputSchema });
```

## Where to read more

- [Fields and types](README.robot.md) describes accepted JSON.
- [Source](src/README.md) and [examples](test/README.md) explain the checks.
- [Protocol](../../README.md) lists other messages shared by the product.
