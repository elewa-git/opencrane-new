# Saved tool definitions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Saved tool definitions

**Reviewing a changed tool**

Admin opens a change → **Check both saved definitions** → Compare the changed fields

## What this is

A small change to a tool can alter what it accepts. An input that once took any value may
now refuse every value, which differs from removing the input altogether. This package
checks the saved definitions so an admin can review such changes accurately.

## Where it fits

The Web comparison uses the checked definitions from a tool policy reply to show an admin
which fields changed, without needing access to a tool server.

This [Tools](../README.md) package runs in the browser. The
[Web comparison](../../../../apps/web/state/tools/comparison/tool-changes.ts) reads the
saved definitions in a [tool policy reply](../policy/src/integrations.ts)
and shows an admin which fields changed. The check runs in memory and
needs no access to a tool server.

```mermaid
flowchart LR
  review["Web<br/>catalogue review"] -.-> definitions["Protocol<br/>saved tool checks"]
  review -.-> policy["Protocol<br/>policy reply"]
  definitions -.-> zod["Zod<br/>JSON checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are both definitions readable?"} -->|Yes| yesPath["Continue to the name check"]
  decision -->|No| noPath["Prevent the review"]
```

- Each definition needs a tool name and a description of its inputs.
- Rules that explicitly accept or refuse every value are kept, along with additional
  information for the full review.
- A valid definition without named properties is accepted and has no named fields to
  compare.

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
