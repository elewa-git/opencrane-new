# Secrets

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Secrets](../README.md) › Main

**Connecting a personal account**

Verify the member's access → **Store a private copy** → Use it for an approved call

## What this is

A member can connect a personal account for an assistant to use. This package keeps the
credential private while the event history records only which copy to use. Someone reading
that history cannot recover the key from it.

## Where it fits

Server saves verified keys, finishes sign-ins and requests renewals. Agent Gateway uses
credentials for authorised tool calls, and Ops cleans up after a connection changes.

```mermaid
flowchart LR
  setup["Server<br/>Account setup"] -->|open the store| secrets["libs/secrets/main<br/>credential storage"]
  gateway["Agent Gateway<br/>approved tool calls"] -.-> secrets
  ops["apps/ops<br/>connection cleanup"] -.-> secrets
  secrets -.->|journal| disk["libs/secrets/files<br/>private storage"]
  secrets -->|identify a copy| stages["Connection stages"]
  secrets -->|manages connection credentials| cluster["Kubernetes<br/>versioned Secrets"]
  staging["Connection staging"] -->|locks one profile| db["PostgreSQL<br/>shared database"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Old copy gone?"} -->|Yes| yesPath["Report removal"]
  decision -->|No| noPath["Leave removal unconfirmed"]
```

- A stored copy grants no access by itself, and the connection command separately records
  which version is active.
- Server can save a key, finish a sign-in or request renewal, but cannot read an active
  credential through these operations.
- [ChatGPT account storage](../chatgpt/README.md) checks the saved grant before replacing it,
  so a late renewal cannot undo a disconnect.
- Removal stays unconfirmed while Kubernetes still returns the old copy.

<details>
<summary>Technical details</summary>

The [Secrets domain](../README.md) keeps credentials private.
This package runs inside its callers. [Account setup](../../tools/account-setup/README.md)
opens the store for [Server](../../../apps/server/src/main.ts). Server can save a verified
key, finish a sign-in and request renewal. It cannot read an active credential through
these operations. [Agent Gateway](../../../apps/agent-gateway/src/credentials/README.md)
uses a credential for an authorised tool call. [Ops](../../../apps/ops/src/worker.ts) runs cleanup
jobs after a connection changes. The [onboarding key worker](../onboarding/README.md)
handles membership changes separately.

[ChatGPT account storage](../chatgpt/README.md) keeps encrypted personal grants in
[private files](../files/README.md).
[Stage checks](../stages/README.md) name and verify each copy.
Connection credentials live in Kubernetes
Secrets, one object for each version. A local journal records which object a
request created. [Connection staging](../connections/staging/README.md) uses a PostgreSQL
lock so two workers cannot change the same profile at once. [Private text checks](../redaction/README.md)
help callers spot private values copied into responses. The caller records business changes
in NATS JetStream.

</details>

## What it is responsible for

- Check the private settings before opening the credential store.
- Match a connection credential to the operation that created it.
- Keep recovery records free of credentials.
- Confirm that the intended copy has disappeared before reporting removal.

## Processes it handles

1. **A member connects a tool.** [Tools](../../tools/credentials/personal/src/personal-key-save.ts)
   checks the member's access and asks Secrets to store a private copy.
   [The connection command](../../tools/credentials/bearer/src/bearer-connections.ts) records which
   version is active. A stored copy alone grants no access.
2. **The member disconnects.** A [cleanup job](../../tools/accounts/maintenance/src/connection-cleanup.ts)
   checks the saved revocation and requests removal of the old copy. If Kubernetes
   still returns that object, removal remains unconfirmed.

## How to run or test it

Run these checks from the repository root. The local file tests use temporary
directories. The connection tests need [the Models test services](../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w libs/secrets/main
nice -n 10 npx vitest run libs/secrets/main/test
nice -n 10 npx vitest run tests/integration/models/credential-custody/test/connection-custody.test.ts tests/integration/models/accounts/test/connection-stage-lock.test.ts
```

Load the connection store from the installation's mounted settings file.
A missing file leaves the store unavailable.

```ts
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';

const custody = await connectionCustodyFromFile('/run/secrets/connection-custody.json');
```

## Where to read more

- [Secrets in the domain map](../../../docs/architecture/areas.md#secrets) explains which jobs belong here.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) describes the host processes.
- [Why handlers run after saved changes](../../../docs/adr/0004-handler-runtime.md) explains background cleanup.
- [Storage and recovery rules](README.robot.md) describe retries, configuration and removal.
- [Personal key requests](../../../docs/api/personal-keys.md) describe the member-facing API.
