# Tool access after approval

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Authz](../README.md) › Tool access after approval

**Rechecking an approved tool call**

Receive the approved position → **Check events since approval** → Caller continues or stops

## What this is

Access can change between approving a tool call and using it, for example when a policy
changes or a grant is revoked. Another agent may also start a call on the same server, which
should not block the first one. This package reads the events saved since approval and tells
the caller whether the approval can still be relied on.

## Where it fits

This [Authz](../README.md) package checks the interval between approval and
use. [Agent Gateway](../../../apps/agent-gateway/README.md) runs the
[dispatcher](../../tools/mcp/sender/src/mcp-dispatch.ts) and
[credential broker](../../tools/credentials/broker/src/credential-broker.ts) that use the
checks. Both supply the original deadline and a connection to the silo’s
[event store](../../event-store/main/README.md).

```mermaid
flowchart LR
  dispatcher["Tool dispatcher"] -.-> check["Tool access"]
  broker["Credential broker"] -.-> check
  check -.-> event["Tool admission name"]
  check -->|reads changes since approval| store["Silo event log"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is the event history since approval complete?"} -->|Yes| yesPath["The caller checks for policy or grant changes"]
  decision -->|No| noPath["The caller stops the pending call"]
```

- If the position has not moved since approval, the check passes without reading the events
  again.
- Records other than the selected server's, including the member's grants, must match their
  approved positions exactly.
- Missing events or a different silo cause a refusal.
- The credential broker must stop at the first failed check, even if the tool call was
  validly admitted.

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
