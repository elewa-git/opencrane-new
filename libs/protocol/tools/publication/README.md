# Tool publication

## What this is

Check whether the agent gateway has applied an administrator’s tool review.
Saving a review records the settings the administrator wants. Web waits for
evidence from the gateway before saying that those settings are ready.

## Where it fits

The [Web store](../../../../apps/web/state/tools/details/README.md) checks
publication progress against the [saved policy](../../main/src/integrations.ts).
[Server tests](../../../../apps/server/test/tools/catalogue/integration-publication.test.ts)
check the same reply against a running gateway. This [Protocol](../README.md)
package checks values in memory. It opens no connections and writes no events.

```mermaid
flowchart LR
  web["Web<br/>Review a tool list"] -->|read progress| server["Server"]
  web -.-> checks["Protocol<br/>Publication checks"]
  tests["Server tests"] -.-> checks
  checks -.-> policy["Protocol<br/>Saved policy type"]
  checks -.-> events["Events<br/>Review fields"]
```

## What it is responsible for

- Check which command, saved position and review an administrator wants to publish.
- Distinguish a pending change from disabled tools and a confirmed publication.
- Match a gateway receipt to the exact review and configuration.

## Processes it handles

If the network drops while publishing, Web can check the original change.
A reply for an older review cannot confirm the new one. On first publication
Web also checks which configuration the gateway actually loaded. Permission
to use a tool still depends on the member and the assistant making the call.

## How to run or test it

A pending reply identifies the change to check again.

```ts
import { toolPublicationStatusSchema } from '@opencrane/protocol-tools-publication';

const change = toolPublicationStatusSchema.parse({ status: 'applying', changeRef: 'review-1' });
```

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-publication
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/publication/test
```

## Where to read more

See the [contract](README.robot.md), [checks](src/README.md), [tests](test/README.md)
and [first review](../../../../apps/web/state/tools/publication/README.md).
