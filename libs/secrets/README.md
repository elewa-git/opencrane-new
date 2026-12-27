# Secrets

[OpenCrane](../../README.md) › [Libraries](../README.md) › Secrets

**Connecting a provider or personal account**

Person connects an account → **Store the private copy** → Approved work uses the connection

## What this is

An administrator may connect a model provider, and a member may link a personal tool account
by supplying a key or by signing in through OAuth. The private details behind each
connection must be available later without being shown to colleagues. Secrets stores them
privately and keeps them out of the saved history of connection changes.

## Where it fits

The server saves personal tool settings, and only Agent Gateway uses the personal key on
approved outgoing tool requests. The server and Models both use this library, but neither
adds a personal key to those requests. Background workers handle key preparation and
cleanup.

```mermaid
flowchart LR
  callers["Server and Models"] -.-> secrets["libs/secrets/main<br/>private credential storage"]
  ops["apps/ops<br/>key preparation and cleanup"] -.-> secrets
  ops -.->|sign service identities| certificates["Service certificates"]
  ops -.->|handle a join| onboarding["Onboarding keys"]
  onboarding -->|check current membership| people["People"]
  onboarding -->|prepare an onboarding key| files
  callers -.->|provider keys| storage["libs/secrets/files"]
  secrets -.->|journal| storage
  chatgpt["ChatGPT accounts"] -.->|encrypted grants| storage
  storage -->|publish once| files["Private files<br/>local storage"]
  secrets -->|verify the stored copy| stages["Connection stages"]
  secrets -->|manages credential versions| cluster["Kubernetes<br/>connection Secrets"]
```

### Business logic

- A repeated save to the same provider key reference leaves the first complete key intact.
- When a save loses its reply, the caller checks the recorded outcome before deleting
  anything, because the key may already be in use.
- Disconnecting a tool starts cleanup after access is revoked, and recovery details remain
  if removal cannot be confirmed.
- Onboarding keys are prepared for current members only when the operator has enabled that
  worker.
- Callers can check a reply for an accidental copy of private text and withhold it.

<details>
<summary>Technical details</summary>

[Secrets](../../docs/architecture/areas.md#secrets) provides storage inside
the processes that handle connections. The [provider routes](../../apps/server/src/providers/routes.ts)
accept a key. [Models](../models/README.md) checks whether a request may
use it. [Private files](files/README.md) publishes each provider key once.
The [stage checks](stages/README.md) identify one pending change and its private copy.
The [main package](main/README.md) stores connection credentials.
[Connection staging](connections/staging/README.md) holds the materials for preparing a saved
connection and locks the profile being changed. [Private text checks](redaction/README.md)
help callers detect copies in responses. [Private replies](replies/README.md) limit the size
of a reply and the fields returned. The optional
[onboarding key worker](onboarding/README.md) checks current
membership before preparing an onboarding key.
The [certificate issuer](certificates/README.md) signs private service identities
for NATS and for the key check between Server and Agent Gateway. Ops runs OpenSSL.

Provider keys and encrypted personal ChatGPT grants live in private files. Each version of a tool credential has
its own Kubernetes Secret. A local journal records how to find that copy.
The business history in NATS JetStream identifies which version is active.

</details>

## What it is responsible for

- Prepare an onboarding key for each current member when the operator enables the worker.
- Store a member’s [ChatGPT grant](chatgpt/README.md) with its registered client and check it before use.
- Keep a saved provider key safe from accidental replacement on retry.
- Record which operation created each private copy of a tool credential.
- Help callers spot private text before returning a result.
- Confirm deletion of the intended copy when a connection is removed.

## Processes it handles

1. **An administrator saves a provider key.** The server stores the private
   value and records a reference in the provider history. A second write to
   that reference leaves the first complete key intact.
2. **A save loses its reply.** The caller checks the recorded outcome before
   deleting anything. Otherwise a retry could remove a key that is already
   in use.
3. **A member disconnects a tool.** The [worker](../../apps/ops/src/worker.ts)
   runs cleanup after revocation. If removal cannot be confirmed, the worker
   still has the recovery details for the next attempt.

## How to run or test it

Run from the repository root. The [provider key tests](files/test/provider-secrets.test.ts)
use temporary directories and need no provider account.

```sh
nice -n 10 npm run typecheck -w @opencrane/secrets
nice -n 10 npx vitest run libs/secrets/files/test/provider-secrets.test.ts
```

Check a reply for an accidental copy using harmless sample text. The result
is `true`, so the caller should withhold the reply.

```ts
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets-redaction';

const patterns = credentialPatterns('example only');
const copied = containsCredentialText('Account: example only', patterns);
```

## Where to read more

- The [personal key API](../../docs/api/personal-keys.md) explains which operations a member can request.
- [Storage and recovery](main/README.robot.md) describes what happens after interrupted writes.
- [Why handlers run after saved changes](../../docs/adr/0004-handler-runtime.md) explains when cleanup starts.
