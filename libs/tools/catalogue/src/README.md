# Tool catalogue

An admin reviews the tools a remote server offers before publishing them for use.

## What it is responsible for

Check each discovery reply against its request. Confirm the saved publication
before asking Models to prepare gateway settings.

## Main files

- [The registry reader](registry-search.ts) checks listing size and removes duplicate addresses.
- [Registration](registration.ts) records a remote service and checks its discovery status.
- [Startup requirements](startup-credentials.ts) reject lasting credentials for a hosted tool.
- [remote.ts](remote.ts) requests descriptions and tool lists. A mismatched reply is refused.
- [inventory.ts](inventory.ts) checks every page and reports unsuitable tools separately.
- [Discovery replies](inventory.validator.ts) define what the tool server must return.
- [Inventory types](inventory.types.ts) distinguish a refused tool from an incomplete catalogue.
- [Hosted images](hosted/README.md) covers image checks and the catalogue of an approved run.
- [Chat offers](turns/README.md) selects the reviewed definitions a computer may receive.
- [Tool access](policy/README.md) covers grants, who can see an explanation and the saved policy.
- [The facts reader](facts.ts) combines registration and grant records with the publication result.
- [Tool instances](instances/README.md) covers status, worker reports and stop requests.
- [gateway-configuration.ts](gateway-configuration.ts) handles the saved publication.
- [gateway-configuration-worker.ts](gateway-configuration-worker.ts) delivers current settings.
- [mcp-catalogue-watch.ts](mcp-catalogue-watch.ts) checks for changed or expired definitions.
- [remote-catalogue-watch.ts](remote-catalogue-watch.ts) finds the servers due for another check.
- [addon-append.ts](addon-append.ts) ties the change to the tool revision the admin reviewed.
- [addon-requests.ts](addon-requests.ts) checks a member's request and the
  admin's decision, including the selected tool's latest review.
- [memory-policy.ts](memory-policy.ts) installs the initial permissions for Memory tools.

## How it connects

The [installation worker](../../../../apps/server/src/integrations/install-worker.ts)
and [catalogue monitor](remote-catalogue-watch.ts)
use [Isolation's HTTPS client](../../../isolation/main/src/network/remote-https.ts) through Tools.
[Ops](../../../../apps/ops/src/worker.ts) checks the publication in NATS JetStream
and takes the PostgreSQL lock before [preparing settings](../../../models/main/src/admission/gateway-generation.ts).
[Delivery](gateway/README.md) uses the same lock.

## How to run or test it

Run `nice -n 10 npx vitest run apps/ops/test/gateway-configuration.test.ts` from
the repository root with [the test services](../README.robot.md#gateway-preparation).
