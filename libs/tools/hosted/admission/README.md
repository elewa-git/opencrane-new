# Hosted image admission

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Hosted tools](../README.md) › Hosted image admission

**Publishing a hosted tool**

Register the tool image → **Decide whether it can run** → Record the tools it offers

## What this is

An administrator needs a decision about the exact image and platform they selected. A pass
for a different image cannot answer that question. Admission checks the original
registration and scan evidence, then shows whether the image can run in this silo.

## Where it fits

Server can request a fresh check, and the private worker claims the scan before fetching the
image. Ops checks the original proof and saves the result, which the capture worker reads
again before saving a tool list.

This [hosted tools](../README.md) library belongs to
[Tools and accounts](../../../../docs/architecture/areas.md#tools-and-accounts).
[Server](../../../../apps/server/src/integrations/routes.ts) can request a fresh check.
The [private worker](../../../../infra/clamav/image-worker.mjs) claims the scan
before it fetches any image bytes. [Ops](../../../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
checks the original proof and saves the result. The [capture worker](../capture/README.md)
checks this result again before saving the tools offered by a Pod.

```mermaid
flowchart LR
  server["Server<br/>administrator request"] -->|request another check| admission["Hosted admission<br/>image and platform"]
  worker["Private worker<br/>scan one image"] -->|claim current attempt| admission
  ops["Ops writer<br/>check original proof"] -->|prepare result| admission
  capture["Hosted capture<br/>verify running image"] -.-> admission
  admission -.-> review["Tool review<br/>authorise a retry"]
  admission -->|read history and claim scans| log["NATS JetStream<br/>installation history"]
  ops -->|save checked result| log
```

### Business logic

- The original registration is checked before any claim or scan result is trusted.
- Only the first worker to claim an attempt may start that scan.
- If a worker loses its reply, the saved claim stops another worker from starting the same
  scan.
- The installation stays unavailable until the required checks are confirmed.
- Each check has an expiry, which is applied whenever the decision is rebuilt.
- A request for another scan must match the member's permission and the saved revision.

## What it is responsible for

- Check the original registration before trusting a claim or scan result.
- Give only the first successful claimant permission to start that scan.
- Rebuild the decision from the event log and apply the expiry of each check.
- Match a request for another scan to the member and saved revision.

## Processes it handles

**An administrator requests another check.** The command checks permission
and the saved decision. The worker claims the new attempt. The reader shows
the updated decision once Ops saves the result.

**A worker loses its reply.** A saved claim prevents a second worker from
starting the same scan. The installation stays unavailable until the required
checks have been confirmed.

## How to run or test it

Run from the repository root with the disposable NATS fixture available.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-hosted-admission
nice -n 10 npx vitest run --maxWorkers=1 apps/ops/test/tools/hosted-admission.test.ts
```

Read the current result without starting the worker.

```ts
import { readHostedAdmission } from '@opencrane/tools-hosted-admission/reader';

const admission = await readHostedAdmission(store, silo, serverId);
```

## Where to read more

See the [source guide](src/README.md), [caller restrictions](README.robot.md)
and the [image checks](../../images/README.md) that supply the evidence.
