# Computer lifecycle

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Computer lifecycle

**Giving an assistant a computer**

Member's assistant is created → **A computer is claimed for the assistant** → Computer pauses when idle and wakes for messages

## What this is

An assistant needs a computer that is ready when a message arrives and can rest when work is
finished. Lifecycle assigns that computer, pauses it when idle and wakes it for new work. A
member can leave a conversation open, and a later message can wake the same computer.

## Where it fits

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.->|resume and record turns| lifecycle["libs/computers/lifecycle<br/>claims and activity"]
  worker["apps/ops<br/>background worker"] -.->|claim and pause| lifecycle
  lifecycle -.-> chat["libs/conversations<br/>turn eligibility and payer"]
  lifecycle -.-> people["libs/people<br/>personal assistant ID and departure checks"]
  lifecycle -.-> store["libs/event-store<br/>NATS JetStream history"]
  lifecycle -.-> isolation["libs/isolation<br/>Kubernetes client"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Are any replies still open?"} -->|Yes| yesPath["Keep the computer awake"]
  decision -->|No| noPath["Pause it after the idle period"]
```

- A requested personal assistant is created only while the member still belongs to the
  installation.
- A computer can be replaced after a confirmed loss, but an old request for the lost
  computer cannot use its replacement.
- When a member leaves, their personal computers are paused and old jobs cannot claim new
  ones.

<details>
<summary>Technical details</summary>

This part of [Computers](../README.md) runs inside Server and Ops. They use
the [lifecycle operations](src/lifecycle.ts) to manage computers. Server imports
[turns](src/turns.ts) directly to record when work starts and ends. The [chat bridge](../../../apps/server/src/chat/turns/bridge-conversation.ts)
asks for a wake-up. The [Ops worker](../../../apps/ops/src/worker.ts) registers
the jobs and starts the [watcher](src/computer-watch.procedure.ts) that compares saved changes with
running computers. [People](../../people/README.md) supplies the personal assistant
ID used for creation and for keeping the computer awake during onboarding.

[Event Store](../../event-store/README.md) keeps the history in NATS JetStream.
The worker supplies a Kubernetes client from [Isolation](../../isolation/README.md)
and a way to deliver a temporary pass. The watcher rebuilds its picture of
activity by following saved events across the assistant’s chats.

</details>

## What it is responsible for

- Create a personal assistant when the member requested one and still belongs to the installation.
- Claim a computer for an assistant and replace it after a confirmed loss.
- Bind a side conversation to its saved request, computer and spending limit.
- Record a turn start, refusal or closure once for the selected computer.
- Wait for open replies to finish before pausing an idle computer.
- Check the saved computer identity before returning a pass for a wake-up.

## Processes it handles

**A member joins.** A worker creates the requested personal assistant and
another job claims its computer. Replaying an old job after the owner leaves
cannot give the former member a new computer.

**A member leaves.** [Ops](../../../apps/ops/src/departure-cleanup.ts) asks
[Lifecycle](src/departure.ts) to pause the member's personal computers.
If a computer was lost, Lifecycle confirms that loss in the event log so
a delayed request cannot claim a replacement after cleanup.

**A reply is in progress.** The watcher tracks open replies across chats.
Even if the idle period has elapsed, a pending reply keeps the computer awake.

**A request names a particular computer.** A caller can specify the
computer and the number of its saved claim. If a loss has led to a replacement,
the old request fails without issuing a pass for that replacement.

## How to run or test it

Run from the repository root after installing the test NATS binary with
[`sh scripts/fetch-nats.sh`](../../../scripts/fetch-nats.sh). The
[idle tests](../../../apps/ops/test/computers/idle.test.ts) and [wake-up tests](../../../apps/ops/test/computers/wake.test.ts)
supply a local stand-in for Kubernetes.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-lifecycle
nice -n 10 npx vitest run apps/ops/test/computers/idle.test.ts apps/ops/test/computers/wake.test.ts
```

Ask for a pass for a specific computer. The caller supplies the store,
token issuer and saved identity. The generation distinguishes successive claims.

```ts
import { resumeComputer } from '@opencrane/computers-lifecycle';

const expected = { computerId: 'desktop', generation: 2 };
const pass = await resumeComputer(store, tokens, silo, assistantId, expected);
```

## Where to read more

- [Job and activity code](src/README.md) shows how the watcher and handlers work together.
- [Lifecycle contracts](README.robot.md) describe the saved identity, idle period and recovery checks.
- [Why each computer has its own disk](../../../docs/adr/0006-computer-disk-and-live-view.md) explains what survives a pause.
