# Tool catalogue

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool catalogue](../README.md) › Source

**Reviewing a remote tool service**

Record the service address → **Check the tools it reports** → Confirm the saved publication

An administrator needs a trustworthy list before letting assistants use a remote service.
Catalogue matches each reply to the request that asked for it. It also confirms the saved
publication before Models prepares settings for the gateway.

## What it is responsible for

Check each discovery reply against its request. Confirm the saved publication
before asking Models to prepare gateway settings.

## Main files

- [Registration](registration.ts) records a remote service and checks its discovery status.
- [Startup requirements](../../credentials/startup/README.md) reject lasting credentials for a hosted tool.
- [Discovery](../../discovery/README.md) checks remote replies and identifies unsuitable tools.
- [Hosted images](hosted/README.md) supply the checks for [each run](../../hosted/capture/README.md).
- [Chat offers](../../offers/README.md) select the reviewed definitions a computer may receive.
- [Tool access](policy/README.md) covers grants, who can see an explanation and the saved policy.
- [The facts reader](facts.ts) combines registration and grant records with the publication result.
- [Tool instances](../../instances/main/README.md) cover status, worker reports and stop requests.
- [gateway-configuration.ts](gateway-configuration.ts) handles the saved publication.
- [The gateway worker](gateway/configuration-worker.ts) delivers current settings.
- [mcp-catalogue-watch.ts](mcp-catalogue-watch.ts) checks for changed or expired definitions.
- [memory-policy.ts](memory-policy.ts) installs the initial permissions for Memory tools.

## How it connects

The installation worker and catalogue monitor use these checks to accept or refuse discovery
replies, while Ops uses them before preparing settings.

The [installation worker](../../../../apps/agent-gateway/src/discovery/install-worker.ts)
and [catalogue monitor](../../../../apps/agent-gateway/src/discovery/remote-catalogue-watch.ts)
use [Isolation's HTTPS client](../../../isolation/network/https/src/remote-https.ts) through Tools.
[Ops](../../../../apps/ops/src/worker.ts) checks the publication in NATS JetStream
and takes the PostgreSQL lock before [preparing settings](../../../models/main/src/admission/gateway-generation.ts).
[Delivery](gateway/README.md) uses the same lock.

### Business logic

- A reply that does not match its request cannot supply tools for review.
- A hosted tool that asks for a lasting credential at startup is refused.

## How to run or test it

Run `nice -n 10 npx vitest run apps/ops/test/gateway/gateway-configuration.test.ts` from
the repository root with [the test services](../README.robot.md#gateway-preparation).
