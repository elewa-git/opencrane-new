# Tool requests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Tool events](../README.md) › Tool requests

**Asking an organisation for a new tool**

Member describes the tool needed → **Check the request and answer** → Member reads the outcome

## What this is

A member may need a tool the organisation has not added, such as a calendar. They describe
the need, and an administrator either points to an added tool or explains why the request
was declined. This package checks that both the request and the answer are complete and tied
to the right person.

## Where it fits

This part of [Tool events](../README.md) runs in memory. The [web contract](../../../protocol/tools/addons/src/addon-requests.ts)
checks incoming text. [Tools](../../../tools/addons/README.md) checks the member's access
and records the result. The [event parser](../../main/src/parse.ts) and
[request list](../../../projections/tools/addons/README.md) use the same record checks.

```mermaid
flowchart LR
  protocol["Web contract"] -.-> requests["Request checks"]
  tools["Tool commands"] -.-> requests
  parser["Event parser"] -.-> requests
  list["Request list"] -.-> requests
  requests -.-> fields["Identifiers and safe text"]
  requests -.-> envelope["Event writer and stream"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Does the administrator's answer add a tool?"} -->|Yes| yesPath["The answer must include the server ID"]
  decision -->|No| noPath["The answer must give a reason"]
```

- A request carries a name and a purpose, and the member may include a link.
- The administrator's answer is recorded with the member's original request, which must
  belong to the person named in the saved event.

## What it is responsible for

- Check the name, purpose and optional link supplied by the member.
- Require a server ID for an addition and a reason for a decline.
- Match the request stream to the person named in the saved event.

## Processes it handles

When a member asks for a calendar tool, the saved request includes the member's
ID. An administrator answers on that same request stream. The reader can show
the answer without giving the member access to the tool.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-requests
nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test/addon-requests.test.ts
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/addons/test/addon-requests.test.ts
```

Check an answer before attaching the administrator's ID.

```ts
import { AddonOutcome, addonDecisionInputSchema } from '@opencrane/events-tools-requests';

const answer = { outcome: AddonOutcome.Added, serverId: 'calendar' };
const decision = addonDecisionInputSchema.parse(answer);
```

## Where to read more

- [Record contracts](README.robot.md) lists the field limits and writer rules.
- [Source guide](src/README.md) explains which check to import.
- [Add-on API](../../../../docs/api/addon-requests.md) describes the requests from the browser.
