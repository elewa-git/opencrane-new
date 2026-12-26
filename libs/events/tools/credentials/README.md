# Tool credential records

## What this is

Check how a hosted tool receives credentials at startup and what the silo
records when it releases a credential for one call. The records identify
the account and the request without exposing a password or token.

## Where it fits

These [Events](../../README.md) checks run in memory. [Tools](../../../tools/catalogue/README.md)
reads an installation request and [Projections](../../../projections/main/src/tool-policy.ts)
rebuilds the saved policy. [Models](../../../models/main/src/credential-release.ts)
checks the account, permission and lease before a call. A lease limits how
long the caller may use a credential. The [event registry](../../main/src/audit-events.ts)
keeps older audit records readable. The [shared request check](../../fields/README.md)
links each release to one call. Reading a record grants no access.

```mermaid
flowchart LR
  tools["Tools<br/>hosted registration"] -.-> startup["Startup<br/>delivery requirements"]
  replay["Projections<br/>saved tool policy"] -.-> startup
  models["Models<br/>account and permit checks"] -.-> release["Release<br/>evidence for one call"]
  server["Server<br/>company call result"] -.-> release
  events["Events<br/>registry and decisions"] -.-> release
  events -.-> startup
  release -.-> fields["Events<br/>request references"]
```

## What it is responsible for

- Describe what an installation requests, including requirements that Tools refuses.
- Check the delivery method, lifetime and image evidence for a short-lived credential.
- Distinguish earlier audit records from personal and company releases.

## Processes it handles

An administrator registers a hosted tool that needs a lasting token. Tools can
read that declaration, explain the refusal and save it. When the silo restarts,
a worker reads the same fields to restore the restriction.
During a permitted call, the release record names the selected account and the
specific request. Replay cannot send the credential again.

## How to run or test it

Run from the repository root. The [release tests](../../../../tests/events/tools/test/credential-release.test.ts)
check missing fields. The [startup tests](../../../../apps/server/test/tools/catalogue/installation/startup-mcp.test.ts)
exercise the installation worker with a disposable NATS server.
The [schema tests](test/README.md) need no service.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-tools-credentials
nice -n 10 npx vitest run libs/events/tools/credentials/test tests/events/tools/test/credential-release.test.ts
nice -n 10 npx vitest run apps/server/test/tools/catalogue/installation/startup-mcp.test.ts
```

The installer can read a request for a lasting token. It fails the startup check.

```ts
import { hostedCredentialContractSchema, startupCredentialContractSchema }
  from '@opencrane/events-tools-credentials/startup';

const request = hostedCredentialContractSchema.parse({ credentialMode: 'startup_lasting' });
const accepted = startupCredentialContractSchema.safeParse(request).success;
// Expect false.
```

## Where to read more

- [Source guide](src/README.md) links each check to its callers.
- [Contracts and limits](README.robot.md) describe both formats.
- [Event catalogue](../../../../docs/architecture/events.md) lists the saved changes.
