# Tool access after approval

## What this is

Check for changes to a tool server or a grant between approval and use.
Two people can call the same tool at the same time. The
second call can proceed if the first call is the only change. A new policy
or a revoked grant must stop it.

## Where it fits

This [Authz](../README.md) package checks the interval between approval and
use. [Agent Gateway](../../../apps/agent-gateway/README.md) runs the
[dispatcher](../../models/main/src/mcp-dispatch.ts) and
[credential broker](../../models/main/src/credential-broker.ts) that use the
checks. Both supply the original deadline and a connection to the silo’s
[event store](../../event-store/main/README.md).

```mermaid
flowchart LR
  dispatcher["Tool dispatcher"] -.-> check["Tool access"]
  broker["Credential broker"] -.-> check
  check -.-> event["Tool admission name"]
  check -->|reads changes since approval| store["Silo event log"]
```

## What it is responsible for

- Accept a matching position without reading the stream again.
- On the selected server, allow only [other tool admissions](../../events/tools/calls/README.md).
- Refuse an incomplete interval, a different silo or a policy change.
- Require an exact match for each other stream, including the member’s grants.
- Stop a credential release on the first failed check, even after a valid admission.

## Processes it handles

An agent awaits a credential. A second agent starts a call on the same
server. The broker checks the events saved since approval through the
position it observed. If only calls started, the broker can continue its
other checks. A change to the grant stops release of the credential.
This package reads events. It cannot grant permission or send the call.

## How to run or test it

Run from the repository root. The tests start a local NATS fixture.

```sh
nice -n 10 npm run typecheck -w @opencrane/authz-tools
nice -n 10 npx vitest run --maxWorkers=1 libs/authz/tools/test
```

Use the position saved during approval and the deadline from the access check.

```ts
import { requireTrackedPosition } from '@opencrane/authz-tools';

const saved = { silo, subject, position: savedPosition };
await requireTrackedPosition(store, saved, serverId, deadline);
```

## Where to read more

- [Source guide](src/README.md) explains which check to call.
- [Tests](test/README.md) cover missing events and concurrent calls.
- [Caller obligations](README.robot.md) describes the range and deadline.
