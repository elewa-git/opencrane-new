# Personal key approval

## What this is

Keep a member's permission check open while Agent Gateway looks up the
registered tool. Approver needs the saved reference and never sees the key.

## Where it fits

[Server](../../../../apps/server/README.md) sends the candidate only to
[Agent Gateway](../../../../apps/agent-gateway/README.md) using the separate
[verification client](../verification/README.md). Gateway and
[Approver](../../../../apps/approver/README.md) can use this protocol to
check the member's grant on a private connection.

```mermaid
flowchart LR
  gateway["Agent Gateway"] -->|Saved reference| channel["Authenticated TLS connection"]
  channel -->|Review and confirm| approver["Approver"]
  approver -->|Review digest and challenge| channel
  channel -->|Permission for this request| gateway
```

## What it is responsible for

- Load the [role files](src/settings.ts) for one end of the exchange.
- Use the same [Service name](../../../secrets/certificates/src/service-name.ts) for
  the certificate and the client connection.
- Verify both service identities with the installation's dedicated certificates.
- Match a request and confirmation on the same connection using fresh random values.
- Close the connection if the peer leaves or a message is late or malformed.

## Processes it handles

The [exchange tests](../../../../apps/approver/test/approval-exchange.test.ts)
run separate listeners. Any replica can handle a new request. A pending
review belongs to one connection. After a disconnect, the caller needs a
fresh review. The [launcher](../../../../infra/dev-stack/private-approval.ts)
uses a separate connection in a package. Owner and Compose stacks keep their local check.

## How to run or test it

Start the deadline before asking for final confirmation. Time spent waiting
for Approver counts towards the time left to authenticate the tool.

```ts
import { confirmationWindowMs } from '@opencrane/tools-credentials-approval/channel';

const deadline = performance.now() + confirmationWindowMs;
```

Run these checks from the repository root. The listener tests use local sockets
and temporary certificates from OpenSSL.

```sh
nice -n 10 npm run typecheck -w libs/tools/credentials/approval
nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/approval/test apps/approver/test
```

## Where to read more

Read the [source guide](src/README.md), [test guide](test/README.md),
[protocol](README.robot.md) or [other credential packages](../README.md).
