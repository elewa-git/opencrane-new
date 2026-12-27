# Reading Memory

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Memory messages](../README.md) › Reading Memory

**Reading saved memory**

Choose a collection → **Check the returned facts** → Open a fact's details

## What this is

A member may still read a fact after losing access to the conversation it came from. The
Memory panel can show the fact, but it must hide the link to that conversation. These checks
remove hidden links and refuse incomplete replies before the panel uses them.

## Where it fits

Server checks access before replying, then the Web reader applies these checks and compares
the reply with what the member requested.

This [Protocol](../../README.md) package runs inside the browser.
[Server](../../../../apps/server/src/memory/README.md) checks access before
replying. The [Web reader](../../../../apps/web/state/memory/requests/memory-panel-reads.ts)
makes the HTTP request, supplies the validator and compares the checked
reply with the request. The validators need no network or database.

```mermaid
flowchart LR
  panel["Web<br/>Memory panel"] -.-> store["Web state<br/>current visit"]
  store -->|requests facts| server["Server<br/>Memory routes"]
  store -.-> reads["Protocol<br/>Memory reads"]
  reads -.-> zod["Zod<br/>reply validation"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the source still visible?"} -->|Yes| yesPath["Keep the source link"]
  decision -->|No| noPath["Discard the source link"]
```

- A page fails the check if its collection is missing or its row count differs from the
  number Server reported.
- References to hidden sources and any text in removal notices are discarded.
- An unavailable fact must come with a reason.
- The store may retry a read only during the specific delay while new permissions take
  effect.

## What it is responsible for

- Check each scope, the collection of facts selected by the member.
- Share [named values](src/read-values.ts) with the website so that its
  controls and the checks on incoming replies agree.
- Check that each page has the number of rows Server reported.
- Discard references to hidden sources and text from removal notices.
- Recognise a delay while new access rights take effect.

## Processes it handles

The reader checks a page before using its cursor. A missing scope or
incorrect count fails the check. When the member selects a fact, the
reader checks the detail separately. An unavailable fact must have a
reason. Only the specific permissions delay lets the store retry a read.

## How to run or test it

Run from the repository root. [Examples](test/memory-reads.test.ts)
cover malformed replies and revoked access.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-memory-reads
nice -n 10 npx vitest run libs/protocol/memory/reads/test
```

A scope list can be empty when the member has no collections to display.

```ts
import { memoryScopesSchema } from '@opencrane/protocol-memory-reads';

const reply = memoryScopesSchema.parse({ scopes: [] });
```

## Where to read more

- [Reply fields](README.robot.md) explains status values and the retry condition.
- [Memory panel](../../../../apps/web/state/memory/README.md) describes how Web discards stale reads.
- [Memory messages](../README.md) covers related commands and receipts.
