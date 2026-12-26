# Startup credentials for hosted tools

## What this is

Check the credentials a hosted tool needs before it can start.
For example, a tool that requires a permanent key must be refused even
if its image has already passed inspection.

## Where it fits

The [installation worker](../../../../apps/agent-gateway/src/discovery/install-worker.ts)
in Agent Gateway supplies the original registration. The
[Catalogue reader](../../catalogue/src/registration.ts) uses the same check
to explain the result to an administrator.

```mermaid
flowchart LR
  worker["Agent Gateway installation worker"] -->|saved registration| review["Startup review"]
  review -->|declared requirements| check["Credential check"]
  status["Catalogue status reader"] -->|declared requirements| check
  review -->|refusal for that registration| log["Silo event log"]
```

## What it is responsible for

Check the declared delivery method and match a startup credential to the
image the administrator reviewed. The check never reads a secret or starts
a process. The [image worker](../../images/README.md) checks the image itself.

## Processes it handles

A tool may request a credential for each call. In that case the startup
review leaves delivery to the call. For a credential needed at startup,
a lasting secret, an incomplete declaration or a different image results
in a refusal. Only the installation worker can save that refusal, and only
while the original registration is current.

## How to run or test it

Use the read-only check when showing a saved registration.

```ts
import { startupContractRejection } from '@opencrane/tools-credentials-startup/registration';

const reason = startupContractRejection(registration.locator, registration.credentialContract);
```

Run the installation tests from the repository root with NATS available.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/startup
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/installation/startup-mcp.test.ts
```

## Where to read more

See [Tool credentials](../README.md), [source files](src/README.md),
the [saved fields](../../../events/tools/credentials/README.md) and
[refusal rules](README.robot.md).
