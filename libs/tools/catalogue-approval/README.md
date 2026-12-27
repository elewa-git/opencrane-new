# Catalogue approval

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Catalogue approval

**Reviewing a service's tools**

Administrator registers a service → **Approve one catalogue read** → Gateway requests the page

## What this is

Before an administrator can review what a service offers, its list of tools has to be read.
This package checks permission for one read at a time. The catalogue agent can ask for
server details or a page of tools without gaining permission to run any of them.

## Where it fits

Gateway sends Approver a request containing only references to saved records and uses the
decision before fetching the page, while keeping the address and page cursor itself.

Within [Tools](../README.md), this package defines the messages between
[Agent Gateway](../../../apps/agent-gateway/README.md) and
[Approver](../../../apps/approver/README.md). The [catalogue agent](../../agents/catalogue/README.md)
asks for server details or a page of tools. Gateway keeps the address and
page cursor. The permission request carries only references to saved records.

```mermaid
flowchart LR
  agent["Catalogue agent"] -->|request a page| gateway["Gateway"]
  gateway -.->|check request| package["Catalogue approval"]
  approver["Approver"] -.->|decide one read| package
  package -->|read saved policy| history["Event store"]
  package -.->|allowed reads| protocol["Tool requests"]
  package -.->|record IDs| events["Event fields"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Do registration and policy still match?"} -->|Yes| yesPath["Allow this one read"]
  decision -->|No| noPath["Refuse the request"]
```

- Only the two read methods used for installation and later refreshes are allowed.
- Each request names one silo, server, registration, policy revision and page. Extra fields
  are rejected in both directions, and a reply must include a decision.
- For an installation, the policy revision must identify the registration. For a refresh,
  the policy revision must come after it. Requests that mix the two jobs are refused.
- An expired or unpublished catalogue can be read again at its new revision, with no
  permission to run its tools.

## What it is responsible for

- Allow the two read methods used for installation and later refreshes.
- Identify one silo, server, registration, policy revision and page request.
- Reject extra fields in either direction. The reply must include a decision.

## Processes it handles

For an installation, the policy revision must identify the registration.
For a refresh it must follow that registration. The shape check catches a
request that mixes the two jobs. The decision checks the latest registration
and policy. Replacing or rejecting a registration stops an old request.
An expired or unpublished catalogue can still be read again at its new
revision. That read gives no permission to run the tools it describes.

## How to run or test it

Run these checks from the repository root with the NATS test binary available.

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
