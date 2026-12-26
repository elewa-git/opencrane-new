# Nightly Memory requests

## What this is

Check the saved night requested by the dispatcher before Memory preparation.
The request identifies a saved event. It cannot supply facts, a payer or a spending limit.

## Where it fits

[Ops](../../../apps/ops/README.md) sends a saved reference to a private
[Agent Gateway listener](../../../apps/agent-gateway/src/maintenance-listener.ts).
This package checks the request there. [Memory](../changes/README.md) reads
the saved event in the silo and checks current access before asking Budget
to reserve an allowance. No model call starts here.

```mermaid
flowchart LR
  worker["Ops dispatcher"] -.-> job["Memory job"]
  job -.-> queue["Handlers<br/>job registration"]
  job -->|Scope and night| gateway["Agent Gateway"]
  gateway -.-> receiver["libs/memory/preparation<br/>request checks"]
  receiver -->|Valid reference| memory["Memory checks"]
  memory -->|Check saved night| events["NATS JetStream"]
```

## What it is responsible for

- Register a [job](src/handler.ts) that checks the saved event before sending a due night.
- Accept only two valid record identifiers on the private preparation route.
- Keep private receipts out of the reply. Tell the worker when to retry.

## Processes it handles

**An event is delivered twice.** Memory checks the original night and returns
its saved result. The worker can acknowledge a confirmed refusal.

**The result is uncertain.** The gateway reports a temporary failure. The
worker retries the same reference without copying any fact text.

## How to run or test it

Run these checks from the repository root. The HTTP test uses a loopback port.

```sh
nice -n 10 npm run typecheck -w @opencrane/memory-preparation
nice -n 10 npx vitest run apps/ops/test/memory/maintenance/memory-prepare.test.ts
```

Check an incoming reference before passing the two identifiers to Memory.

```ts
import { preparationRequest } from '@opencrane/memory-preparation/request';

const reference = preparationRequest.parse({ scopeId: 'personal-47', nightId: 'night-12' });
console.log(reference.nightId);
```

## Where to read more

- [Memory](../README.md) explains which package owns the facts.

- [Source guide](src/README.md) lists the files that check and answer a request.
- [Delivery contract](README.robot.md) explains the request limit and status codes.
