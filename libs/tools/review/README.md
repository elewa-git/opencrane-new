# Review and publish tools

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › Review and publish tools

**Choosing tools for assistants**

Administrator reviews a tool → **Save and prepare the choice** → Delivery worker checks installation

## What this is

Administrators decide which tools assistants may offer. A service can later change a tool,
so each choice applies only to the description and revision the administrator saw. This step
checks and records those choices, then prepares the list that can appear in Agent Gateway's
settings.

## Where it fits

Server submits the administrator's request, Catalogue shares the same checks for hosted
services and image scans, and Gateway configuration uses the reviewed list to prepare
routes.

[Server](../../../apps/server/src/integrations/README.md) accepts the administrator's
request. This package checks their access and records one change in the event log.
[Catalogue](../catalogue/README.md) uses the same checks when it registers a hosted
service or requests an image scan. [Gateway configuration](../../models/main/src/admission/gateway-generation.ts)
uses the reviewed list to prepare routes for Agent Gateway.

```mermaid
flowchart LR
  server["Server"] -->|submits a review or a mode| policy["Tool review"]
  policy -->|checks a change| writer["Tool command writer"]
  catalogue["Hosted registration and scans"] -->|submits a checked request| writer
  writer -->|confirms administrator access| access["Member and permission checks"]
  writer -->|appends once| log["NATS JetStream"]
  policy -->|reads saved choices| log
  config["Gateway configuration"] -->|checks the reviewed list| policy
```

### Business logic

```mermaid
flowchart TD
  decision{"Access valid and review current?"} -->|Yes| yesPath["Record the choice"]
  decision -->|No| noPath["Refuse the change"]
```

- A review must match the installed server, connection and tool revisions, so an old choice
  cannot approve a changed tool.
- Published tools become ready only after the delivery worker checks the result of
  installing the settings.
- If a reply is lost, the same author can repeat the same request to recover its original
  result.
- A recovered result describes the earlier request, while current policy decides whether the
  tool is still available.
- Agents still need permission for each call through Agent Gateway.

<details>
<summary>Technical details</summary>

Check administrative tool choices and prepare the reviewed catalogue for Agent Gateway.

An administrator chooses which tools an assistant may offer. A choice applies
to the description and revision the administrator saw. When a service changes
a tool, the old choice cannot silently grant access to the replacement.

</details>

## What it is responsible for

- Match a review to the installed server, connection and tool revisions.
- Record changes to the tool mode and publication requests.
- Recover the original result of a retry after a reply is lost.
- Prepare the list of tools that can appear in Gateway settings.

This package holds no account keys and makes no calls to tool servers.
An agent still needs permission for each call through Agent Gateway.

## Processes it handles

**Publish reviewed tools.** Load the server history, check the review revision
and save the administrator's request. The [delivery worker](../catalogue/src/gateway/README.md)
checks the result of installing the settings before the tools become ready.

**Repeat a request.** If the browser lost the reply, confirm the saved command
and its author. A receipt describes what happened then. The current policy
decides whether the tool is still available.

## How to run or test it

To check what a server can publish, pass its saved events in sequence order.
A missing entry means the caller must leave that server out of the new settings.

```ts
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { publicationEntry } from '@opencrane/tools-review/publication';

const policy = toolPolicyFromRows(rows);
const entry = publicationEntry(policy);
```

Use the [local test services](../../models/main/README.robot.md#run-and-test).
From the repository root, run the review and publication tests.

```sh
nice -n 10 npm run typecheck -w libs/tools/review
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/integrations/administration
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/catalogue/test/hosted-admission-boundary.test.ts
```

## Where to read more

See [Tools and accounts](../README.md), the [source guide](src/README.md),
the [command rules](README.robot.md) and the [saved events](../../events/tools/catalogue/README.md).
