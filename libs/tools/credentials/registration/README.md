# Tool connection registration

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Tool connection registration

**Connecting a personal tool account**

Admin reviews the tool server → **Match the account to that review** → Verify the member's account

## What this is

Administrators sometimes replace a tool server or approve a new list of tools. A member's
saved account must still point to the version that was reviewed. This package checks that
link and finds the tool that can confirm whose account it is.

## Where it fits

Key saving, sign-in and account selection all supply saved records to this package and use
its answer to decide whether to continue.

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

### Business logic

```mermaid
flowchart TD
  decision{"Does the review cover the latest registration?"} -->|Yes| yesPath["Continue to the caller's access checks"]
  decision -->|No| noPath["Require a later review"]
```

- A connection must match the latest registered address and account type.
- Registering a server again or changing its tool list calls for a later review, and an
  older review cannot authorise the replacement.
- Only a published, read-only tool that costs the member nothing can verify a personal
  account.
- Without such a tool, the profile cannot claim a verified account from this check.
- A match grants no permission, so callers check access and decide where requests go.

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
