# Welcome confirmation and recovery

## What this is

Confirm welcome answers and recover pending jobs after a worker restarts.

## Where it fits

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

## What it is responsible for

Check the saved question, answer, generation and membership. Confirm the original assistant
assignment when one exists. Record completion once and leave the answer pending after removal.

## Processes it handles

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
