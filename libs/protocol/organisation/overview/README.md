# Organisation overview replies

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Organisation messages](../README.md) › Organisation overview replies

**Running an organisation**

Open the organisation overview → **Check tasks and sources** → Follow a permitted link

## What this is

Owners and administrators open the overview to find the tasks waiting for them. An empty
list can mislead if one of its sources was unavailable. These checks keep the tasks, the
state of each source and the menu permissions clear before anything appears.

## Where it fits

The server sends a page of saved results after checking access, and the website uses these
checks to decide what it can safely display.

[Server](../../../../apps/server/src/overview/README.md) reads a limited number
of saved results from PostgreSQL and checks access before returning a page.
[Web state](../../../../apps/web/state/organisation/README.md) uses these
[organisation checks](../README.md) in memory before displaying the reply.

```mermaid
flowchart LR
  web["Web<br/>overview store"] -->|requests a page| server["Server<br/>overview route"]
  server -->|reads saved results| db["PostgreSQL<br/>read tables"]
  web -.-> checks["Protocol Organisation<br/>overview reply"]
  checks -.-> members["Membership events<br/>viewer role"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do role and read permission allow it?"} -->|Yes| yesPath["Menu link shown"]
  decision -->|No| noPath["Menu link hidden"]
```

- Unsupported tasks, actions, sources and page positions are rejected.
- The viewer and menu fields must be present even when their values are empty.
- A missing or invalid permission keeps its menu link closed.
- A result is described as current only after its time has been verified, and an unavailable
  source stays visible even when no tasks are listed.
- The server checks access again when someone opens a destination.

<details>
<summary>Technical details</summary>

Check the tasks, source status and menu permissions in an organisation overview.
Help owners and administrators see where they need to act and which
information may be missing.

</details>

## What it is responsible for

- Reject unsupported tasks, actions, sources and page cursors.
- Require the viewer and menu fields even if their values are empty.
- Keep a missing or invalid permission from opening a menu link.

## Processes it handles

**Open the page.** Web checks which sources have caught up. It verifies each
time before describing a result as current. An unavailable source must stay
visible even when no tasks are listed.

**Follow a link.** The [menu](../../../../apps/web/state/navigation/organisation/organisation-pages.ts)
uses the viewer's role and each page's read permission. Server checks access
again when the person opens a destination.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-organisation-overview
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/organisation/overview/test
```

Check a page with no tasks or menu entries.

```ts
import { overviewReplySchema } from '@opencrane/protocol-organisation-overview';

const reply = { rows: [], next: null, sources: [], viewer: null, capabilities: null };
const page = overviewReplySchema.parse(reply);
```

## Where to read more

- [Reply fields](README.robot.md) lists the required fields and supported choices.
- [Source](src/README.md) explains the difference between a checked value and a permission.
- [Tests](test/README.md) shows when an invalid field hides a link or rejects the whole page.
