# Desktop viewing events

## What this is

Check read-only desktop sessions, refusals and the reasons a view stopped.
A member may need to see an assistant's screen without taking control of its
keyboard or mouse. A separate request lets the member send input for a limited
time. The Computer must first stop work and provide
[proof that the desktop is ready](../control/src/stop-proof.ts).

## Where it fits

Within [Computer events](../README.md), the [Server](../../../../apps/server/src/computers/view.ts)
chooses whether to open a desktop view. It uses these reasons to record a
refusal or a stop.
The [registry](../../main/src/bridge-events.ts) checks
the fields when the event store saves or replays the record. This library
works in memory. It neither connects to the Computer nor handles pictures.

```mermaid
flowchart LR
  server["Server<br/>desktop sessions"] -.-> viewing["Viewing<br/>record checks"]
  store["Event store<br/>save and replay"] -.-> registry["Events<br/>registry"]
  registry -.-> viewing
  viewing -.-> fields["Shared fields<br/>identifier checks"]
```

## What it is responsible for

- Bind a session to the Computer generation, member, assistant and conversation.
- Require an expiry that includes a time zone.
- Check why an admitted session stopped or why an attempt failed.

## Processes it handles

A member who loses access during a view gets a stop record for that session.
If the service refused the original request, it records the attempt instead.
Viewing leaves the [Computer lifecycle](../main/README.md) unchanged.

[Control records](../control/README.md) identify the person and the Computer generation.
A lease needs a receipt showing that work has stopped. If the proxy cannot
confirm the final input, the record says that the outcome is still uncertain.

## How to run or test it

Check a refused attempt even if the caller could not identify a conversation.

```ts
import { computerViewRefusedDataSchema, ViewRefusal } from '@opencrane/events-computers-viewing/views';

const attempt = { attemptId: 'view_1', reason: ViewRefusal.Admission };
const refusal = computerViewRefusedDataSchema.parse(attempt);
```

Run from the repository root. Registry tests check that both records
use the same validators at save and replay.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-computers-viewing
nice -n 10 npx vitest run --maxWorkers=1 libs/events/computers/viewing/test libs/events/main/test/registry.test.ts
```

## Where to read more

- [Session examples](test/README.md) cover expiries, refusals and stops.
- [Source guide](src/README.md) shows where to find the reason codes.
- [Record formats](README.robot.md) lists the required fields.
- [Desktop delivery](../../../../apps/server/src/computers/viewing/README.md) explains when Server stops a session.
