# Record identifiers

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Record messages](../README.md) › Record identifiers

**Returning to a saved record**

Open a link or reload a tab → **Check the record identifier** → Ask Server for the record

## What this is

A member may reload a tab while a tool is still waiting for review. The browser then relies
on a saved reference to ask for the latest result. This check catches a missing or damaged
reference before it can become a request.

## Where it fits

The website runs this check on references from links and browser storage, then decides
whether to send a request.

[Web](../../../../apps/web/state/tools/publication/publication-reference.ts) owns browser storage.
[Account navigation](../../../../apps/web/state/navigation/personal-pages.ts) reads query parameters.
This package checks the identifier using the [Events rule](../../../events/fields/src/ids.ts).
Only Server can decide whether the member may read the record.

```mermaid
flowchart LR
  web["Web<br/>stored reference"] -.-> check["Protocol<br/>identifier check"]
  check -.-> events["Events<br/>record ID pattern"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the saved tool reference valid?"} -->|Yes| yesPath["Ask for the latest result"]
  decision -->|No| noPath["Remove it from the tab"]
```

- Missing identifiers and characters that would change a request path are rejected.
- The browser follows the same identifier format as the saved records.
- An invitation link needs both of its IDs checked.
- A malformed tool reference is removed from the tab.
- A valid identifier grants no access, because only Server can decide whether the member may
  read the record.

## What it is responsible for

- Reject missing identifiers and characters that would change a request path.
- Keep browser validation consistent with the saved record format.
- Leave storage, requests and authorisation to the caller.

## Processes it handles

When a member opens an invitation, Web checks both IDs in the link.
When a member returns to a tool, Web checks the saved reference. A valid reference lets
Web ask for the latest result. Web removes a malformed one from this tab.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-record-ids
nice -n 10 npx vitest run libs/protocol/record/ids/test
```

The same check handles missing and malformed references.

```ts
import { isRecordId } from '@opencrane/protocol-record-ids';

const valid = isRecordId('review_42');
```

## Where to read more

- [Identifier contract](README.robot.md) describes the accepted characters and limits.
- [Record messages](../README.md) explains which other public checks belong here.
