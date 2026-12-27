# Desktop input leases

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Computers](../../README.md) › [Desktop control](../README.md) › Desktop input leases

**Taking over an assistant's desktop**

Computer confirms the pause → **One session receives a timed lease** → Member returns the desktop

## What this is

A member stepping in for a paused assistant needs a clear turn at the keyboard. A lease
gives one session that turn for a limited time, so two sessions cannot send input at once.
Desktop input remains disabled in normal use, and the current relay runs only in tests.

## Where it fits

This part of [desktop control](../README.md) runs inside Server.
[Control requests](../main/README.md) check the member’s access and supply a
callback to check it again. The lease reader checks the saved pause receipt
and Computer generation before allowing input. The [desktop protocol](../../rfb/README.md)
checks the session before forwarding each message.

```mermaid
flowchart LR
  request["Control<br/>requester checks"] -.->|grant or return| lease["Leases<br/>one writer session"]
  lease -.-> summary["Auth<br/>current Computer and pause proof"]
  lease -.-> control["Control events<br/>lease fields"]
  lease -.-> store["Event Store"]
  store -->|read and save| history["NATS JetStream<br/>Computer history"]
  relay["Desktop relay in tests"] -->|check each input| lease
```

### Business logic

```mermaid
flowchart TD
  decision{"Did the Computer confirm all input stopped?"} -->|Yes| yesPath["Save the confirmed closure"]
  decision -->|No| noPath["Keep the assistant paused"]
```

- Only the current writer may renew, and renewals stay within the original time limit.
- Closing a session blocks new input first, then waits for the last message to finish.

## What it is responsible for

- Match the saved Computer, pause receipt, requester and process before granting a lease.
- Check access again while the member has control.
- Stop input when permission lapses, the session expires or the member returns control.
- Save whether the Computer confirmed delivery of all outstanding input.

## Processes it handles

**A member renews a lease.** Only the current writer may renew it. A renewal
can change the next expiry within the original time limit.

**A session closes.** The writer stops accepting input before waiting for the
last message to finish. If the Computer cannot confirm closure, the saved
result prevents work from resuming.

## How to run or test it

Run from the repository root with the [test NATS server](../../../../scripts/fetch-nats.sh).
The tests use a local stream and keep the production switch off.

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-control-leases
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control/writer-lease.test.ts
```

The test passes a checked request and the callback that confirms the member’s
access during the write. Returning the desktop stops new input immediately.

```ts
import { returnWriter } from '@opencrane/computers-control-leases';

const returning = await returnWriter(store, silo, request, checkAccess);
```

## Where to read more

- [Lease contracts](README.robot.md) describe access, expiry and closing a writer.
- [Lease code](src/README.md) points to the command and session checks.
- [Control events](../../../events/computers/control/README.md) define the saved records.
- [Server tests](../../../../apps/server/test/computers/control/README.md) cover requests and refusals.
