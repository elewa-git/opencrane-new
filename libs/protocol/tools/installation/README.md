# Tool installation

## What this is

Check replies while an admin searches for and registers a tool server.
A registration may have reached Server even when the browser lost the
reply. The admin needs the correct reference to check the original request.

## Where it fits

This [Tools](../README.md) package runs in the browser. The
[Web stores](../../../../apps/web/state/tools/installation/README.md) send HTTP requests
to [Server](../../../../apps/server/README.md) and check each reply before
the [installation page](../../../../apps/web/src/app/features/tools/installation/README.md)
displays it. The checks run in memory without contacting a registry or starting a tool.

```mermaid
flowchart LR
  page["Installation<br/>admin page"] -->|requests a search or change| stores["Web<br/>installation stores"]
  stores -->|reads or registers| server["Server<br/>tool settings"]
  stores -.-> checks["Protocol<br/>installation replies"]
  checks -.-> zod["Zod<br/>field checks"]
```

## What it is responsible for

- Check names, versions and HTTPS addresses in a registry search.
- Distinguish a remote registration reference from a hosted server registration.
- Check the progress of discovery and mark missing definitions for another check.
- Recognise when the result of a hosted change remains uncertain.

## Processes it handles

An admin can choose a remote address and ask what tools the server offers.
Web checks each reply before showing the list for review. When an admin
submits a hosted package instead, Web also needs a server ID to follow
the package checks. Neither kind of registration gives anyone permission
to run a tool.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-tools-installation
nice -n 10 npx vitest run libs/protocol/tools/installation/test
```

A remote registration can return just a reference.

```ts
import { remoteRegistrationReplySchema } from '@opencrane/protocol-tools-installation';

const saved = remoteRegistrationReplySchema.parse({ changeRef: 'registration-1' });
```

## Where to read more

- [Reply fields](README.robot.md) lists the limits and discovery defaults.
- [Implementation](src/README.md) and [examples](test/README.md) cover missing details.
- [Protocol](../../README.md) lists other requests and replies.
