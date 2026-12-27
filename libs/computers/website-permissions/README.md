# Website permission connections

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Computers](../README.md) › Website permission connections

**Checking website list changes**

Send change reference → **Confirm current access** → Match the answer

## What this is

When an administrator edits a website list, Admin API needs to know that the person still
has access before the change is saved. Admin API asks Agent Gateway, which asks Approver to
check current access. This package supplies the checks that make sure each service is
talking to the expected one, while the list and browser credentials stay inside Admin API.
Only the test setup uses it so far.

## Where it fits

This [Computers](../README.md) package carries a reference to a website change.
[Destinations](../destinations/README.md) asks for a decision and checks current
access again before saving. The [test setup](../../../infra/dev-stack/test/website-permission.ts)
starts the [Gateway](../../../apps/agent-gateway/src/permissions/website-listener.ts)
and [Approver](../../../apps/approver/src/permissions/website-listener.ts) HTTPS
listeners. No installed route uses this transport yet.

```mermaid
flowchart LR
  admin["Admin API"] -->|request a change| gateway["Agent Gateway"]
  gateway -->|confirm membership| approver["Approver"]
  admin -.->|check requests| transport["libs/computers/website-permissions"]
  gateway -.->|check both connections| transport
  approver -.->|check replies| transport
  transport -.->|validate fields| contract["Website permission contract"]
  transport -.->|check host and role| peers["Service certificate checks"]
```

### Business logic

- A matching answer does not save the change by itself, because Destinations checks current
  access again first.
- Permission to change a website list does not allow an unchecked connection to a website.

## What it is responsible for

- Load only the four files for one [role](src/settings.ts) from a disposable test mount.
- Require the expected peer on a fresh, mutually authenticated TLS connection.
- Check requests and answers against the [shared contract](../../protocol/computers/destinations/README.md).
- Cancel the outstanding operation when a caller leaves.

## Processes it handles

An administrator changes a list. Admin API sends a digest of the command to
Agent Gateway. Gateway asks Approver to check current access. A different
member, change or request id in the answer prevents the save.

## How to run or test it

From the repository root, run the [Admin API tests](../../../apps/admin-api/test/README.md).

```sh
nice -n 10 npm run typecheck -w @opencrane/computers-website-permissions
nice -n 10 npx vitest run --maxWorkers=1 apps/admin-api/test
```

Use the private listener port and the client identity for this connection.
For a private Service, supply the installation namespace as well. The
[certificate checks](../../secrets/certificates/README.md) run before opening
a connection.

```ts
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import { configuredWebsiteClient } from '@opencrane/computers-website-permissions/configuration';

const settings = { identity, port: listener.port };
const check = configuredWebsiteClient(settings, WebsiteService.Gateway);
const answer = await check(change, signal);
```

## Where to read more

- [Technical guide](README.robot.md) describes the peers, request and deadline.
- [Source guide](src/README.md) lists the client and handler.
