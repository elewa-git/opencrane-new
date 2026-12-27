# Organisation task pages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Administration](../README.md) › Organisation task pages

**Reviewing organisation tasks**

Load saved records → **Order tasks and check cursor** → Show page or refresh

## What this is

Administrators checking an organisation overview need the most urgent work first across
several sources. This package orders those tasks into pages and checks the saved position
before continuing. An unavailable source stays visible so a gap never hides tasks from
another feed.

## Where it fits

[Server](../../../apps/server/src/overview/README.md) reads small sets of
organisation records from PostgreSQL. It calls this [Admin](../README.md)
package in memory and checks access before returning any rows.
[Web](../../../apps/web/state/organisation/README.md) displays the page and
can send its cursor back to request the next one.

```mermaid
flowchart LR
  web["Web<br/>organisation overview"] -->|requests a page| server["Server<br/>overview route"]
  server -->|reads saved results| views["PostgreSQL<br/>read tables"]
  server -.-> pages["Admin Overview<br/>task order and cursor"]
  pages -.-> fields["Protocol Organisation<br/>task and source fields"]
  pages -.-> digest["Events<br/>result fingerprint"]
  pages -.-> zod["Zod<br/>cursor fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the saved page position still current?"} -->|Yes| yesPath["Return the next page"]
  decision -->|No| noPath["Refuse it so Web can ask for a new first page"]
```

- When several sources describe the same record, only its most urgent task appears.

## What it is responsible for

- Keep a single task when different sources describe the same record.
- Put unresolved outcomes first and use recorded times to break ties.
- Refuse an out-of-date cursor so a task cannot silently move past the reader.
- Require every source to be current before reporting that no tasks remain.

## Processes it handles

**Continue a page.** A cursor records the position after the last displayed
task. The package checks the source positions and the order of the tasks
again before returning the next result.

**Handle a change.** If new results arrive or an expiring check moves a row,
the old cursor becomes invalid. Server refuses the request. Web can ask for
a fresh first page.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/admin-overview
nice -n 10 npx vitest run --maxWorkers=1 libs/admin/overview/test apps/server/test/administration/org-overview.test.ts
```

Keep an unavailable source visible even when it supplied no rows.

```ts
import { buildOverview } from '@opencrane/admin-overview';
import type { OverviewSource } from '@opencrane/admin-overview/types';

const people: OverviewSource = {
  name: 'people', status: 'unavailable', checkpoint: null,
  checkedAt: '2026-02-01T00:00:00.000Z', rows: [],
};
const page = buildOverview([people]);
```

## Where to read more

- [Page limits](README.robot.md) describes the cursor fields and when they expire.
- [Source](src/README.md) explains how to order tasks and report a gap.
- [Examples](test/README.md) show what happens to a cursor after a change.
- [Browser messages](../../protocol/organisation/overview/README.md) describes what Web checks.
