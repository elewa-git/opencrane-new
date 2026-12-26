# Personal key verification

## What this is

Protect a personal key while Agent Gateway checks the member’s account.
A replacement key has no secret reference yet. Server needs the account
identifier before it can store the replacement.

## Where it fits

The [personal key save](../personal/README.md) needs one private exchange with
[Agent Gateway](../../../../apps/agent-gateway/README.md). The two services
prove their identities to each other with certificates. The registration in
the silo determines which MCP the Gateway can contact.

```mermaid
flowchart LR
  server["Server"] -->|unsaved key and connection revision| client["Private client"]
  client -->|mutual TLS| gateway["Agent Gateway"]
  gateway ---|permission for the saved reference| approver["Approver"]
  verifier["Verification agent"] -->|fixed identity check| gateway
  gateway -->|one approved HTTPS request| mcp["Registered MCP"]
  gateway -->|account subject| client
  client -->|checked subject| server
```

## What it is responsible for

- Accept a member and connection reference with one key and no tool instructions.
- Restrict [Approver](../../../../apps/approver/README.md) to the saved connection reference.
  In a packaged installation the [private exchange](../approval/README.md) binds
  the initial review and the final permission check to the same TLS connection.
- Restrict the destination to the installation's private verification listener.
- Reject malformed replies and any account identifier that exposes the key.

The client has no authority to choose a tool or save a credential.
The saved review tells Gateway when permission to contact the tool expires.
[Secrets](../../../secrets/README.md) handles storage after verification.

## Processes it handles

**Normal setup.** The client sends a single request on a new encrypted connection.
The [verification agent](../../../agents/personal/verification/src/check.ts)
receives only the reviewed tool name. The [Gateway adapter](../../../../apps/agent-gateway/src/credentials/identity.ts)
holds the candidate until it has checked the destination and permission. A redirect,
a timeout or an invalid account ends that attempt.

**Read-only recovery.** The client stays unavailable. The recovery process can
start without a private key for this operation.

## How to run or test it

Supply the installation settings and a validated command.

```ts
import { installedKeyCheck } from '@opencrane/tools-credentials-verification/client';

const verify = await installedKeyCheck(process.env);
if (verify)
  await verify(command);
```

Run from the repository root. The contract tests use synthetic values only.

```sh
nice -n 10 npx vitest run libs/tools/credentials/verification/test
```

## Where to read more

Read the [credential packages](../README.md), [implementation](src/README.md),
[tests](test/README.md) and [wire contract](README.robot.md).
