# Tool catalogue revisions

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool catalogue revisions

**Checking whether a reviewed tool has changed**

Discover a server's tool list → **Compare it with saved versions** → Decide what needs another review

## What this is

A tool can change after someone has reviewed it. This package checks that a saved tool list
still matches its definitions and reviews, so a later change can be noticed. A review also
covers the recorded price in cents and the information the reviewer saw.

## Where it fits

The [tool events](../README.md) include a [catalogue](../catalogue/README.md)
that the browser can read. This package runs in Node. The
[event store](../../../event-store/main/src/append-checks.logic.ts) checks a discovered
list before saving it. The [policy reader](../../../projections/tools/policy/src/tool-review.logic.ts)
compares saved revisions and reviews before retaining a choice.

```mermaid
flowchart LR
  store["Event Store"] -.-> revision["Tool revisions"]
  policy["Policy reader"] -.-> revision
  delivery["Remote tool delivery"] -.-> revision
  revision -.-> records["Catalogue types"]
  revision -.-> json["Lossless JSON"]
```

### Business logic

- Every tool name in a list must be distinct and match its saved definition.
- When a later list differs, the caller decides which tools need another review.
- A server's declared revision requirement is read exactly, without rounding large numbers.
- Passing these checks grants no permission to send a call to a tool.

## What it is responsible for

- Check that tool names are distinct and match their saved definitions.
- Check the recorded hints, revision and digest of the whole tool list.
- Read the revision requirement a remote server advertised during discovery.

## Processes it handles

[Discovery](../../../tools/discovery/README.md) calculates a digest from each
tool name and revision. If a later list differs, the caller decides what needs
another review. [Remote delivery](../../../tools/remote/README.md) reads the
same declared requirement. The checks run in memory and grant no permission
to send a call.

## How to run or test it

Read the exact revision requirement without rounding a large number.

```ts
import { revisionContract } from '@opencrane/events-tools-revisions';

const details = '{"io.opencrane/expectedRevision":{"version":9007199254740993}}';
const discovery = '{"capabilities":{"experimental":' + details + '}}';
const requirement = revisionContract(discovery);
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-revisions
nice -n 10 npx vitest run --maxWorkers=1 libs/events/tools/revisions/test
```

## Where to read more

See the [revision rules](README.robot.md), [source guide](src/README.md)
and [revision tests](test/README.md).
