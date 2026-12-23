# Computers

## What this is

Computers keeps an assistant's working environment available when a member
needs it. Someone can send a message, wait while a sleeping computer wakes
and then watch the assistant work on its desktop. When the assistant finishes,
the computer can pause until the next request.

## Where it fits

[Computers](../../docs/architecture/areas.md#computers) links chat activity
to the life of an assistant's computer. The [chat bridge](../../apps/server/src/chat/bridge-conversation.ts)
can request a wake-up. The [worker](../../apps/ops/src/worker.ts) checks the
actual computer against the saved history in NATS JetStream.

The [main package](main/README.md) runs inside the server and worker. It
decides when to start or pause a computer and handles desktop pictures.
[Isolation](../isolation/README.md) supplies the client that talks to Kubernetes.
The assistant runs on the computer itself.

```mermaid
flowchart LR
  server["apps/server<br/>chat and viewing"] -.-> computers["libs/computers<br/>computer management"]
  ops["apps/ops<br/>background worker"] -.-> computers
  computers -.-> auth["libs/auth<br/>temporary credentials"]
  computers -.-> store["libs/event-store<br/>saved computer changes"]
  computers -.-> isolation["libs/isolation<br/>computer operations"]
  isolation -->|checks and updates computers| cluster["Kubernetes<br/>running workloads"]
  store -->|reads and saves changes| log["NATS JetStream<br/>event history"]
```

## What it is responsible for

- Keep track of which computer belongs to each assistant.
- Keep a computer awake while a reply is pending.
- Resume an idle computer or replace one that has been lost.
- Supply a view of the desktop without letting a viewer type or click.

## Processes it handles

1. **A chat goes quiet.** The worker checks recent activity across the
   assistant's chats. It waits for all open replies to finish before
   pausing the computer.
2. **A member sends another message.** The server requests the same computer.
   The worker starts it and delivers a short-lived pass before recording
   that the computer is ready.
3. **The computer has been replaced.** A wake-up request for the old computer
   cannot issue a pass to its replacement. The caller needs the current
   computer's identity before trying again.

## How to run or test it

Run from the repository root. The [wake-up tests](../../apps/ops/test/wake.test.ts)
start a local NATS server. Install its binary first with
[`sh scripts/fetch-nats.sh`](../../scripts/fetch-nats.sh).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers
nice -n 10 npx vitest run apps/ops/test/wake.test.ts
```

Check a computer that became ready a minute ago and has no recorded
activity. With a five-minute idle period, the result is `false`.

```ts
import { computerActivity } from '@opencrane/computers';

const activity = computerActivity();
const readyAt = '2026-10-01T12:00:00Z';
const checkedAt = Date.parse('2026-10-01T12:01:00Z');
const idle = activity.isIdle('assistant', readyAt, checkedAt, 5 * 60_000);
```

## Where to read more

- [Why computers keep their own disk](../../docs/adr/0006-computer-disk-and-live-view.md) explains storage and live viewing.
- [Desktop routes](../../apps/server/src/computers/README.md) explain who may watch a desktop.
- [Computer contracts](main/README.robot.md) cover time limits and connection checks.
