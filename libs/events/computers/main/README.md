# Computer lifecycle and profiles

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Computer events](../README.md) › Computer lifecycle and profiles

**Tracking Computer lifecycle and profiles**

Record Computer state or profile → **Validate lifecycle, profile or delegation** → Rebuild state and delegation history

## What this is

An assistant runs on an isolated Computer, and the silo records when that Computer is
claimed, ready, suspended, resumed, lost or retired. These checks keep that history readable
so that Auth and Server can identify the last change to the Computer. They also cover its
tool profile, earlier changes of control and child turns started by other work. The Computer
application runs the actual processes.

## Where it fits

Within [Computer events](../README.md), the [event registry](../../main/src/registry.ts) and
[Computer event definitions](../../main/src/bridge-events.ts) use these checks
when the silo saves and replays a change. The checks run in memory. The
[Computer application](../../../../apps/computer/README.md) owns its running
processes. This package starts no Pod and has no access to the desktop.

```mermaid
flowchart LR
  store["Event store<br/>write and replay"] -.-> registry["Events<br/>registered records"]
  server["Server<br/>Computer history"] -.-> computers
  projections["Projections<br/>delegation history"] -.-> computers
  registry -.-> computers["Computer events<br/>record checks"]
  computers -.-> fields["Shared fields<br/>identifiers and digests"]
  computers -.-> envelope["Event envelope<br/>stream and writer"]
  computers -.-> turns["Conversation turns<br/>sharing and outcomes"]
```

### Business logic

- Claim and resume records hold a reference to the token and never the token itself.
- A profile change lists every built-in tool, so readers can rebuild the list from one
  event.
- A child turn cannot name itself as its parent.
- Watching the desktop does not count as a change to the Computer's state.

<details>
<summary>Technical details</summary>

Check recorded Computer lifecycle changes, profiles and earlier changes of control.

An assistant runs on an isolated Computer. The silo records when that
Computer is claimed, ready, suspended, resumed, lost or retired. A [desktop
view](../viewing/README.md) lets a member watch the screen for a limited
time. Taking control requires a separate decision.

[Lifecycle checks](src/lifecycle.ts) let Auth and Server identify the last
change to the Computer without counting someone watching its desktop.
[Delegation checks](src/delegation.ts) let readers trace a child turn back
to the Computer and parent turn that started it.

</details>

## What it is responsible for

- Check which assistant and Computer a lifecycle record identifies.
- Check the profile image, installed program inventory and built-in tools.
- Read earlier records that identify who took control and who returned it.
- Check a delegated turn and its recorded outcome before replay.

## Processes it handles

On a claim, the writer records a token reference. On resume, it supplies a
reference for the new token. Neither record contains the token itself.
Older readiness reports can omit the generation.

A profile change lists all built-in tools for that profile. Readers can rebuild
the inventory using one event without asking a running Computer. A remote
tool server has its own [catalogue records](../../tools/catalogue/README.md).

A delegation links a child turn to the work that requested it.
[Projections](../../../projections/delegations/src/delegations.ts) use the saved
start and outcome to rebuild a history in PostgreSQL. Reading a delegation
cannot start another turn or grant access to it.

## How to run or test it

Check which Computer was lost before marking an assistant as unavailable.

```ts
import { computerLostDataSchema } from '@opencrane/events-computers/lifecycle';

const lost = computerLostDataSchema.parse({ assistantId: 'assistant', computerId: 'worker' });
```

Run from the repository root. The registry tests check saved examples and
the toolset tests cover invalid profiles. The delegation tests reject a child
that names itself as its parent and check that earlier records still replay.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-computers
nice -n 10 npx vitest run --maxWorkers=1 libs/events/computers/main/test tests/events/tools/test/toolset.test.ts
nice -n 10 npx vitest run --maxWorkers=1 tests/events/computers/test/delegation.test.ts
nice -n 10 npm run check:events
```

## Where to read more

- [Module guide](src/README.md) lists the owners for each record.
- [Record formats](README.robot.md) gives the direct imports and replay rules.
- [Current takeover records](../control/src/control.ts) check the lease and proof.
- [Event catalogue](../../../../docs/architecture/events.md) describes which services react.
