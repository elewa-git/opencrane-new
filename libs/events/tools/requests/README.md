# Tool requests

## What this is

Check a member’s request for a tool and the administrator’s answer.
A request describes a need. The answer either identifies a tool the organisation
added or explains why the request was declined.

## Where it fits

This part of [Tool events](../README.md) runs in memory. The [web contract](../../../protocol/tools/addons/src/addon-requests.ts)
checks incoming text. [Tools](../../../tools/addons/README.md) checks the member's access
and records the result. The [event parser](../../main/src/parse.ts) and
[request list](../../../projections/main/src/addon-requests.ts) use the same record checks.

```mermaid
flowchart LR
  protocol["Web contract"] -.-> requests["Request checks"]
  tools["Tool commands"] -.-> requests
  parser["Event parser"] -.-> requests
  list["Request list"] -.-> requests
  requests -.-> fields["Identifiers and safe text"]
  requests -.-> envelope["Event writer and stream"]
```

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
