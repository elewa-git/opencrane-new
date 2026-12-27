# Catalogue approval

## What this is

Check one read of a registered remote tool catalogue before Gateway requests a page.
An administrator can review the tools a service offers without giving
the catalogue agent permission to run them.

## Where it fits

Within [Tools](../README.md), this package defines the messages between
[Agent Gateway](../../../apps/agent-gateway/README.md) and
[Approver](../../../apps/approver/README.md). The [catalogue agent](../../agents/catalogue/README.md)
asks for server details or a page of tools. Gateway keeps the address and
page cursor. The permission request carries only references to saved records.

```mermaid
flowchart LR
  agent["Catalogue agent"] -->|request a page| gateway["Gateway"]
  gateway -.->|check request| package["Catalogue approval"]
  approver["Approver"] -.->|check reply| package
  package -.->|allowed reads| protocol["Tool requests"]
  package -.->|record IDs| events["Event fields"]
```

## What it is responsible for

- Allow the two read methods used for installation and later refreshes.
- Identify one silo, server, registration, policy revision and page request.
- Reject extra fields in either direction. The reply must include a decision.

## Processes it handles

For an installation, the policy revision must identify the registration.
For a refresh it must follow that registration. The shape check catches a
request that mixes the two jobs. The caller must still check current access.

## How to run or test it

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/tools-catalogue-approval
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/catalogue-approval/test
```

Check the response before matching it to the request.

```ts
import { catalogueReply } from '@opencrane/tools-catalogue-approval/reference';

const checked = catalogueReply.parse(response);
```

## Where to read more

Read the [message rules](README.robot.md), [source guide](src/README.md)
and [test cases](test/README.md). The [installation worker](../../../apps/agent-gateway/src/discovery/install-worker.ts)
keeps the temporary permission for a new registration.
