# Computer events

## What this is

Check recorded Computer lifecycle changes, profiles, desktop views and earlier changes of control.

An assistant runs on an isolated Computer. The silo records when that
Computer is claimed, ready, suspended, resumed, lost or retired. A desktop
view lets a member see the screen for a limited time. Taking control requires
a separate decision.

[Lifecycle checks](src/lifecycle.ts) let Auth and Server identify the last
change to the Computer without counting someone watching its desktop.

## Where it fits

Within [Computer events](../README.md), the [event registry](../../main/src/registry.ts) and
[Computer event definitions](../../main/src/bridge-events.ts) use these checks
when the silo saves and replays a change. The checks run in memory. The
[Computer application](../../../../apps/computer/README.md) owns its running
processes. This package starts no Pod and has no access to the desktop.

```mermaid
flowchart LR
  store["Event store<br/>write and replay"] -.-> registry["Events<br/>registered records"]
  server["Server<br/>desktop sessions"] -.-> computers
  registry -.-> computers["Computer events<br/>record checks"]
  computers -.-> fields["Shared fields<br/>identifiers and digests"]
```

## What it is responsible for

- Check which assistant and Computer a lifecycle record identifies.
- Check the profile image, installed program inventory and built-in tools.
- Read earlier records that identify who took control and who returned it.
- Check the time limit on a desktop view and the reason it ended.

## Processes it handles

On a claim, the writer records a token reference. On resume, it supplies a
reference for the new token. Neither record contains the token itself.
Older readiness reports can omit the generation.

A profile change lists all built-in tools for that profile. Readers can rebuild
the inventory using one event without asking a running Computer. A remote
tool server has its own [catalogue records](../../tools/catalogue/README.md).

## How to run or test it

Check which Computer was lost before marking an assistant as unavailable.

```ts
import { computerLostDataSchema } from '@opencrane/events-computers/lifecycle';

const lost = computerLostDataSchema.parse({ assistantId: 'assistant', computerId: 'worker' });
```

Run from the repository root. The registry tests check saved examples and
the toolset tests cover invalid profiles.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-computers
nice -n 10 npx vitest run --maxWorkers=1 libs/events/computers/main/test libs/events/main/test/toolset.test.ts
nice -n 10 npm run check:events
```

## Where to read more

- [Module guide](src/README.md) lists the owners for each record.
- [Record formats](README.robot.md) gives the direct imports and replay rules.
- [Current takeover records](../../main/src/takeover.ts) check the lease and proof.
- [Event catalogue](../../../../docs/architecture/events.md) describes which services react.
