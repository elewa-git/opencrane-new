# Desktop viewing events

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [Computer events](../README.md) › Desktop viewing events

**Watching an assistant's desktop**

Ask to view the desktop → **Check the viewing record** → Save the session or refusal

## What this is

A member may want to watch an assistant's screen while it works, leaving the keyboard and
mouse alone. Each viewing session, refusal and stop needs a clear record so the history
shows who could watch and why a view ended. This library checks those records in memory and
leaves the connection and pictures to other parts.

## Where it fits

Within [Computer events](../README.md), the [Server](../../../../apps/server/src/computers/view.ts)
chooses whether to open a desktop view. It uses these reasons to record a
refusal or a stop.
The [registry](../bridge/src/bridge-events.ts) checks
the fields when the event store saves or replays the record. This library
works in memory. It neither connects to the Computer nor handles pictures.

```mermaid
flowchart LR
  server["Server<br/>desktop sessions"] -.-> viewing["Viewing<br/>record checks"]
  store["Event store<br/>save and replay"] -.-> registry["Events<br/>registry"]
  registry -.-> viewing
  viewing -.-> fields["Shared fields<br/>identifier checks"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Was the view admitted?"} -->|Yes| yesPath["Record session and later stop"]
  decision -->|No| noPath["Record a refused attempt"]
```

- Every session names the Computer generation, member, assistant and conversation, and its
  expiry must include a time zone.
- A refused request is saved as an attempt, even when the conversation could not be
  identified.

<details>
<summary>Technical details</summary>

The installed viewer is read-only. The code also checks separate requests for temporary control, but that feature is switched off in ordinary use. Any handover would first need the Computer to stop work and provide
[proof that the desktop is ready](../control/src/stop-proof.ts).

</details>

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
nice -n 10 npx vitest run --maxWorkers=1 libs/events/computers/viewing/test tests/events/contracts/test/registry.test.ts
```

## Where to read more

- [Session examples](test/README.md) cover expiries, refusals and stops.
- [Source guide](src/README.md) shows where to find the reason codes.
- [Record formats](README.robot.md) lists the required fields.
- [Desktop delivery](../../../../apps/server/src/computers/viewing/README.md) explains when Server stops a session.
