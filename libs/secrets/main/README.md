# Secrets

## What this is

Store provider keys and connection credentials for OpenCrane.
An admin can save a model provider key. A member can connect a personal account
for an assistant to use. The saved event names the private copy, so someone
reading the event history cannot recover the key from it.

## Where it fits

This back-end library runs inside its callers. The [server](../../../apps/server/src/main.ts)
sets up storage when it starts. The [models process](../../../apps/server/src/models-main.ts)
uses keys for authorised requests. [Ops](../../../apps/ops/src/worker.ts) runs cleanup
jobs after a connection changes. When an operator enables personal keys,
the same worker can prepare a key for each new member.

Provider keys and encrypted personal ChatGPT grants live in private files. Connection credentials live in Kubernetes
Secrets, one object for each version. A local journal records which object a
request created. PostgreSQL supplies a lock so two workers cannot change the same
profile at once. The caller records business changes in NATS JetStream.

```mermaid
flowchart LR
  server["Server and Tools<br/>account and provider requests"] -.-> secrets["libs/secrets<br/>credential storage"]
  models["libs/models<br/>authorised calls"] -.-> secrets
  ops["apps/ops<br/>key preparation and cleanup"] -.-> secrets
  secrets -.-> people["People<br/>current membership"]
  secrets -->|writes keys, grants and recovery details| disk["Private files<br/>keys and journal"]
  secrets -->|manages credentials through local proxy| cluster["Kubernetes<br/>connection Secrets"]
  secrets -->|locks one profile| db["PostgreSQL<br/>shared database"]
  models -.-> events["libs/event-store<br/>saved connection events"]
```

## What it is responsible for

- Prepare a personal key only while the member still belongs to the organisation.
- Keep the first complete provider key saved for each reference.
- Keep each personal ChatGPT grant with its registered client and member.
- Check a saved grant before replacing it so a late renewal cannot undo a disconnect.
- Match a connection credential to the operation that created it.
- Keep recovery records free of credentials.
- Confirm that the intended copy has disappeared before reporting removal.
- Help callers spot private values copied into responses.

## Processes it handles

1. **An admin saves a key.** The [provider route](../../../apps/server/src/providers/routes.ts)
   checks access and asks Secrets to store the key. Models records the reference
   in `provider.key_saved`. If the response is lost, the server checks saved
   history before removing any file.
2. **A member connects a tool.** [Tools](../../tools/accounts/src/personal/personal-key-save.ts)
   checks the member's access and asks Secrets to store a private copy.
   [The connection command](../../models/main/src/bearer-connections.ts) records which
   version is active. A stored copy alone grants no access.
3. **The member disconnects.** A [cleanup job](../../tools/accounts/src/connection-cleanup.ts)
   checks the saved revocation and requests removal of the old copy. If Kubernetes
   still returns that object, removal remains unconfirmed.

## How to run or test it

Run these checks from the repository root. The local file tests use temporary
directories. The connection tests need [the Models test services](../../models/main/README.robot.md#run-and-test).

```sh
nice -n 10 npm run typecheck -w libs/secrets/main
nice -n 10 npx vitest run libs/secrets/main/test
nice -n 10 npx vitest run libs/models/main/test/connection-custody.test.ts libs/models/main/test/connection-stage-lock.test.ts
```

Load the connection store from the installation's mounted settings file.
A missing file leaves the store unavailable.

```ts
import { connectionCustodyFromFile } from '@opencrane/secrets';

const custody = await connectionCustodyFromFile('/run/secrets/connection-custody.json');
```

## Where to read more

- [Secrets in the domain map](../../../docs/architecture/areas.md#secrets) explains which jobs belong here.
- [Application responsibilities](../../../ARCHITECTURE.md#application-responsibilities) describes the host processes.
- [Why handlers run after saved changes](../../../docs/adr/0004-handler-runtime.md) explains background cleanup.
- [Storage and recovery rules](README.robot.md) describe retries, configuration and removal.
- [Personal key requests](../../../docs/api/personal-keys.md) describe the member-facing API.
