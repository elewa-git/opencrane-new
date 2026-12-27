# Private service certificates

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Private service certificates

**Setting up private services**

Choose a private directory → **Sign each service certificate** → Check callers on connection

## What this is

Private services need to know who is at the other end of a connection. During installation,
each service role receives a certificate that the other side can check. Budget and website
permissions later use those checks to confirm a caller's role.

## Where it fits

The NATS and Gateway installers call the issuer, then give each service only the files for
its own role.

[Secrets](../README.md) owns the shared signing request.
[Approver](../../tools/credentials/approval/README.md) uses the same
[private address](src/service-name.ts) when issuing and checking its certificate.
[Admin API](../../../apps/admin-api/README.md) and Approver check that each
listener has one [IP address](src/address.ts) before starting it.
[Event Store](../../event-store/main/README.md) chooses the NATS identities.
The [key installer](../../../infra/dev-stack/key-check-certificates.ts)
uses a separate authority for Server and Agent Gateway. Both installers pass
the [Ops launcher](../../../apps/ops/src/provisioning/openssl.ts) to the issuer.

```mermaid
flowchart LR
  setup["NATS and Gateway setup"] -->|peer name and roles| issue["Certificate issuer"]
  issue -->|request and file paths| ops["Ops launcher"]
  ops -->|sign with the selected authority| files["Private setup directory"]
  peers["Private services"] -->|peer name and role| checks["Certificate checks"]
  apps["Admin API and Approver"] -->|listener IP| address["Address check"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Certificate valid for this role?"} -->|Yes| yesPath["Caller's role confirmed"]
  decision -->|No| noPath["Identity check fails"]
```

- The installer creates the private directory and signing authority, chooses the certificate
  lifetime and distributes the files.
- For personal key checks, only Server receives the client identity and only Gateway
  receives the listener identity.
- The personal key checks between Server and Agent Gateway use a separate signing authority.
- A certificate proves identity, and permission to use a tool is decided elsewhere.

<details>
<summary>Technical details</summary>

Issue service certificates in the private directory chosen by the installer. The
certificate lets two services check who is at the other end of a connection.
[Budget](../../budgets/commands/README.md) and
[website permissions](../../computers/website-permissions/README.md) use these
checks to confirm the caller's role and the validity of each certificate.
The website tests also load one read-only Secret per role. Each contains
the expected peer's public certificate and only the local private key.

</details>

## What it is responsible for

Prepare a request for the supplied subject, write the requested extensions
and ask the caller's launcher to sign it. The caller creates the private
directory and authority, chooses the lifetime and distributes each role's files.
The issuer does not decide who has permission to use a tool.

## Processes it handles

For NATS, each peer needs a certificate and its own user credentials.
Event Store creates the user credentials and asks this package to sign the
certificate. For personal key checks, the installer issues two distinct roles.
Only Server gets the client identity. Only Gateway gets the listener identity.

## How to run or test it

Pass the launch function and a private directory containing the authority files.
The issuer creates a new private key, so use a fresh name.

```ts
import { issueCertificate } from '@opencrane/secrets-certificates/issue';

const options = { days: 30 };
await issueCertificate(runOpenSsl, directory, 'client', '/CN=client', options);
```

Run the checks from the repository root with Node and OpenSSL available.

```sh
nice -n 10 npm run typecheck -w @opencrane/secrets-certificates
nice -n 10 node --experimental-strip-types --test infra/dev-stack/key-check-certificates.test.ts
```

## Where to read more

See the [issuer contract](README.robot.md) for the required files and defaults
and [private verification](../../tools/credentials/verification/README.md) for
the connection that uses the two service identities.
