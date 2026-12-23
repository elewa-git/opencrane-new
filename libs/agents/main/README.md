# Assistant setup for applications

## What this is

Give Server and Ops one place to import assistant setup operations.
The [Agents domain](../README.md) covers personal assistants and assistants
that a group shares. This package lists the parts the applications can use.
Open the package that owns a decision to change how it works.

## Where it fits

Server uses this library to show a welcome question or create a shared assistant.
Ops uses it to check previously saved answers and find unfinished work after a
restart. The imported code runs in each caller. There is no Agents service to
deploy and no database connection to configure here.

```mermaid
flowchart LR
  server["Server"] -.->|imports questions and creation| main["Agents · main"]
  ops["Ops"] -.->|imports completion and recovery| main
  main -.->|exports onboarding| welcome["Personal onboarding"]
  main -.->|exports creation| shared["Shared assistants"]
```

## What it is responsible for

- Expose progress, survey and persona operations to Server.
- Expose the welcome script, completion handler and recovery operation.
- Expose the command that creates a shared assistant.
- Keep the file layout of both packages private to their owners.

## Processes it handles

**A member returns to welcome.** Server looks up the saved version and variant
through `welcomeScripts`. Ops uses the same package’s completion handler after
Server has saved the answer. Before a personal message is saved, the
[chat route](../../../apps/server/src/chat/routes.ts) asks the same package
to confirm that the member has finished their welcome.

**An administrator sets up an assistant.** Server passes the signed-in member
and the request to `createSharedAssistant`. The shared package returns the saved
change identifier or refuses the request.

## How to run or test it

Run from the repository root with NATS, PostgreSQL and Docker available.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents
nice -n 10 npx vitest run apps/server/test/shared-assistant.test.ts apps/ops/test/welcome-recovery.test.ts
```

```ts
import { welcomeScripts } from '@opencrane/agents';

const firstStep = welcomeScripts['welcome-v1'].assistant;
```

## Where to read more

- [Public exports](src/index.ts) lists every name available to callers.
- [Personal onboarding](../personal/onboarding/README.md) explains answer checks and recovery.
- [Shared assistants](../shared/README.md) explains ownership and access.
- [Package contract](README.robot.md) links each export to its implementation.
