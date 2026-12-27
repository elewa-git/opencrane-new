# Tool publication

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Tool messages](../README.md) › Tool publication

**Making a reviewed tool available**

Save the tool review → **Check the gateway's evidence** → Show the settings as ready

## What this is

Saving a tool review records what an administrator wants. The agent gateway still has to
apply those settings. This package checks the evidence that it has done so before Web shows
them as ready.

## Where it fits

Web compares publication progress with the saved policy, and server tests check the same
reply against a running gateway.

The [Web store](../../../../apps/web/state/tools/details/README.md) checks
publication progress against the [saved policy](../policy/src/integrations.ts).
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

### Business logic

```mermaid
flowchart TD
  decision{"Does all the required evidence match?"} -->|Yes| yesPath["Show settings as ready"]
  decision -->|No| noPath["Leave them unconfirmed"]
```

- A change can be pending, disabled or confirmed as published, and each state is kept
  separate.
- A receipt must match the exact review and configuration, so a reply for an older review
  cannot confirm a newer one.
- If the network drops, Web can check the original change again.
- Permission to use a published tool still depends on the member and the assistant making
  the call.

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
