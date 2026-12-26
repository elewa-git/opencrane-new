# Tool connection registration

## What this is

Check which registered server and reviewed tool can identify a member’s account.
An administrator can change a tool server or approve a new catalogue. A saved
profile must still refer to the installation the administrator reviewed.

## Where it fits

[Personal keys](../personal/README.md) identifies the tool approved for a key
check. [Agent Gateway](../../../../apps/agent-gateway/src/credentials/README.md)
runs that tool after checking permission. [Tool accounts](../../accounts/README.md)
and [Models](../../../models/main/README.md) compare the server and profile
when a member signs in, selects an account or asks an assistant to use it.

```mermaid
flowchart LR
  keys["Personal keys"] -->|looks up the identity tool| registration["Connection registration"]
  accounts["Tool accounts"] -->|checks a sign-in address| registration
  models["Models"] -->|checks a selected profile| registration
  registration -->|reads publication and review| review["Tool review"]
  registration -->|matches the latest registration| events["Tool events"]
  registration -->|identifies the address| digest["Address digest"]
```

## What it is responsible for

- Match a connection to the latest registered address and account mode.
- Require a later review when a server registers or its tool list changes.
- Identify the published, read-only tool that can verify a personal account
  without charging the member.

Callers supply saved events. This package makes no requests, handles no key
and grants no permission. Callers check access and decide where to send a request.

## Processes it handles

**A member saves a key.** Find the tool chosen for account verification and
return its reviewed revision. If the server has no identity tool, the profile
cannot claim a verified account from that check.

**An administrator replaces a server.** A new registration changes which
address a profile can use. An older review cannot authorise that replacement.

## How to run or test it

Use the server’s ordered records. The result distinguishes an unavailable
server from one with a published review for this connection.

```ts
import { connectionServer } from '@opencrane/tools-credentials-registration/server';

const registration = connectionServer(rows, connectionId);
```

The [tests](test/README.md) need no database or network.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/registration
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/registration/test
```

## Where to read more

See [Tool credentials](../README.md), [source files](src/README.md),
[review rules](../../review/README.md) and [exact checks](README.robot.md).
