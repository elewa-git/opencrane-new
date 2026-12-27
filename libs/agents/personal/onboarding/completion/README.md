# Welcome confirmation and recovery

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal onboarding](../README.md) › Welcome confirmation and recovery

**Joining an organisation**

Save the welcome answer → **Confirm the answer** → Continue to other checks

## What this is

A member may answer the last welcome question and close the page straight away. This
background step checks the saved answer and marks the welcome as complete. If a worker stops
halfway, it finds the unfinished work after a restart, so the saved answer can still be
confirmed.

## Where it fits

Ops runs these checks and the recovery search, using People to confirm membership and the
expected assistant.

[Ops](../../../../../apps/ops/src/worker.ts) registers the handler and starts recovery.
[Handlers](../../../../handlers/README.md) tracks delivery in PostgreSQL.
[People](../../../../people/README.md) supplies the expected assistant identity. NATS
JetStream holds the member’s saved answer and completion.

```mermaid
flowchart LR
  ops["Ops"] -.->|register worker| worker["Welcome completion"]
  worker -.->|check membership| people["People"]
  worker -.->|confirm the answer| store["Event store"]
  worker -.->|restore missing jobs| jobs["Handlers"]
```

### Business logic

- The question, answer, survey generation and membership must all match before completion is
  recorded.
- When the welcome began with an assistant assignment, that original assignment is confirmed
  too.
- Completion is recorded once, and a repeated delivery recognises the earlier result.
- Confirmation lets the other personal chat checks proceed, but does not replace them.
- If the member has been removed, their answer stays pending.

## What it is responsible for

Check the saved question, answer, generation and membership. Confirm the original assistant
assignment when one exists. Record completion once and leave the answer pending after removal.

## Processes it handles

**Why can I close the browser after my answer is saved?**

```mermaid
sequenceDiagram
  participant Web
  participant Server
  participant Log as Event log
  participant Ops
  Web->>Server: Send welcome answer
  Server->>Log: Save answer
  Log-->>Server: Answer recorded
  Server-->>Web: Confirm save
  Ops->>Log: Read saved answer and welcome
  alt Membership and answer still valid
    Ops->>Log: Record completion once
  else Membership withdrawn
    Note over Ops: Leave answer pending
  end
```

When delivery stops between saving an answer and recording completion, recovery looks for the
original job and receipt. A retried delivery can recognise an earlier completion. It cannot
complete a newer welcome.

## How to run or test it

Run from the repository root. The integration tests need NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-completion
nice -n 10 npx vitest run apps/ops/test/onboarding/welcome-recovery.test.ts
```

```ts
import { welcomeCompletionHandler }
  from '@opencrane/agents-personal-onboarding-completion/welcome-completion';
import type { EventStore } from '@opencrane/event-store/jetstream';

declare const store: EventStore;

const handler = welcomeCompletionHandler(store);
```

## Where to read more

- [Personal onboarding](../README.md) shows the member journey and the other packages.
- [Source guide](src/README.md) identifies the code to change.
- [Implementation details](README.robot.md) describe the checks and their limits.
