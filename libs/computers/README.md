# Computers

[OpenCrane](../../README.md) › [Libraries](../README.md) › Computers

**Giving an assistant a computer**

Member sends a message → **Wake the computer if needed** → Check access before viewing

## What this is

An assistant needs a working computer when someone asks it to do something. That computer
can sleep between requests, so a new message may have to wake it first. A member with access
to the chat can then watch the work on its desktop.

## Where it fits

Server requests wake-ups and shows the desktop, while the Ops worker compares each running
computer with its saved history.

[Computers](../../docs/architecture/areas.md#computers) links chat activity
to the life of an assistant's computer. The [chat bridge](../../apps/server/src/chat/turns/bridge-conversation.ts)
can request a wake-up. The [worker](../../apps/ops/src/worker.ts) checks the
actual computer against the saved history in NATS JetStream. Isolation supplies
the client that talks to Kubernetes.

Server and Ops both use Lifecycle. The [desktop route](../../apps/server/src/computers/view.ts)
asks Viewing to check the member’s chat access. Server opens the stream to the
expected Pod and owns the browser connection. Remote Framebuffer (RFB) is the
protocol that carries the desktop pictures. Temporary [control](control/README.md) stays switched off.

| Package | When to use it |
| --- | --- |
| [Destinations](destinations/README.md) | Check and save the list of websites assistants may visit. |
| [Website permissions](website-permissions/README.md) | Ask over private HTTPS whether the member can save a website change. |
| [Lifecycle](lifecycle/README.md) | Assign a computer, record turns and decide when it can pause or resume. |
| [Viewing](viewing/README.md) | Check desktop access and renew permission to watch. |
| [Control](control/main/README.md) | Check and record requests for temporary control. |
| [Leases](control/leases/README.md) | Keep desktop input with one authorised session. |
| [Pausing](control/pausing/README.md) | Verify that assistant work stopped before a member takes control. |
| [Remote Framebuffer](rfb/README.md) | Check desktop messages or capture one picture for Server. |
| [Private callers](private-callers/README.md) | Match short-lived credentials to an active private chat turn for the Computer gateway proxy. |

```mermaid
flowchart LR
  server["apps/server<br/>chat and desktop requests"] -.->|resume and record turns| lifecycle["libs/computers/lifecycle<br/>claims and activity"]
  ops["apps/ops<br/>background worker"] -.->|claim and pause| lifecycle
  server -.->|check access| viewing["libs/computers/viewing<br/>desktop access"]
  server -.->|check desktop messages| rfb["libs/computers/rfb<br/>live pictures and screenshots"]
  admin["libs/admin/permissions<br/>web settings requests"] -.-> destinations["libs/computers/destinations<br/>web access settings"]
  lifecycle -.-> store["libs/event-store<br/>computer and policy changes"]
  server -.->|check requests| control["Control<br/>requests"]
  control -.-> lease["Leases<br/>temporary input"]
  lease -.-> store
  control -.-> viewing
  control -.-> store
  server -.->|check stop receipts| pausing["Control<br/>pause assistant work"]
  pausing -.-> store
  viewing -.-> store
  destinations -->|request approval in tests| website["libs/computers/website-permissions<br/>private permission request"]
  destinations -.-> store
  lifecycle -.-> isolation["libs/isolation<br/>Kubernetes and web policy"]
  destinations -.-> isolation
  proxy["Computer gateway proxy"] -.->|match active turn| privateCallers["libs/computers/private-callers"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is a reply still pending?"} -->|Yes| yesPath["Keep the computer awake"]
  decision -->|No| noPath["Check recent activity before pausing"]
```

- A computer stays awake while any reply is pending, and it can pause once recent activity
  across all the assistant's chats has ended.
- On waking, the saved identity is checked before a temporary pass is delivered, and a lost
  computer can be replaced.
- Watching requires chat access and refuses keyboard input, while temporary control stays
  switched off.
- Publishing a screenshot needs a separate file scan and another access check.
- Owners and admins set the permitted websites, and anyone whose list is out of date must
  reload before saving.

## What it is responsible for

- Keep track of which computer belongs to each assistant.
- Let owners and admins set the web domains assistants may visit.
- Keep a computer awake while a reply is pending.
- Resume an idle computer or replace one that has been lost.
- Supply a view of the desktop without letting a viewer type or click.
- Match short-lived private chat turn credentials to one active turn on a Computer until the turn closes or its grant expires.

## Processes it handles

**An admin limits web access.** [Admin](../admin/permissions/src/egress/domains.ts)
asks Destinations to save the organisation’s list. If another admin changed it
in the meantime, the first admin needs to reload before saving.

**A chat goes quiet.** The worker checks recent activity across the assistant's
chats. It waits for all open replies to finish before pausing the computer.

**A member sends another message.** If the assistant's computer is asleep,
Server requests a wake-up. The worker checks the saved computer identity
before delivering a temporary pass.

**A member watches the assistant.** Server checks access and opens a live view.
Remote Framebuffer forwards display requests but refuses keyboard input. A screenshot
requires a separate file scan and another access check before publication.

## How to run or test it

Run from the repository root. The [wake-up tests](../../apps/ops/test/computers/wake.test.ts)
and [desktop tests](../../apps/server/test/computers/control/writer-lease.test.ts) use a local NATS
server. Install its binary first with [`sh scripts/fetch-nats.sh`](../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-lifecycle -w @opencrane/computers-viewing
nice -n 10 npm run typecheck -w @opencrane/computers-destinations
nice -n 10 npx vitest run apps/ops/test/computers/wake.test.ts apps/server/test/computers/control/writer-lease.test.ts
```

Check a computer that became ready a minute ago and has no recorded
activity. With a five-minute idle period, the result is `false`.

```ts
import { computerActivity } from '@opencrane/computers-lifecycle/activity';

const activity = computerActivity();
const readyAt = '2026-10-01T12:00:00Z';
const checkedAt = Date.parse('2026-10-01T12:01:00Z');
const idle = activity.isIdle('assistant', readyAt, checkedAt, 5 * 60_000);
```

## Where to read more

- [Why computers keep their own disk](../../docs/adr/0006-computer-disk-and-live-view.md) explains storage and live viewing.
- [Desktop routes](../../apps/server/src/computers/README.md) explain who may watch a desktop.
- [Lifecycle contracts](lifecycle/README.robot.md) describe how Ops claims and suspends computers.
- [Viewing contracts](viewing/README.robot.md) give the access checks and time limits.
- [Destination settings](destinations/README.robot.md) explain who can change web access.
