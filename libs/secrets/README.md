# Secrets

## What this is

Store provider keys and connection credentials for OpenCrane.
The library keeps private values out of the event log. A saved connection identifies
which copy of a credential can be used. Callers check permission before using it.

## Where it fits

This back-end library serves the server, the Models process and background workers.
It stores provider keys as private files. It reaches Kubernetes through a local
proxy to store credentials for connected accounts.

```mermaid
flowchart LR
  server["apps/server<br/>back end"] -.-> secrets["libs/secrets<br/>private credentials"]
  ops["apps/ops<br/>background workers"] -.-> secrets
  models["libs/models<br/>AI access rules"] -.-> secrets
  secrets -->|stores keys and recovery records| files["Private files<br/>protected directories"]
  secrets -->|checks and updates credentials| proxy["Kubernetes<br/>local proxy"]
  secrets -.-> projections["libs/projections<br/>database lock"]
  secrets -.-> contracts["libs/protocol and libs/events<br/>connection checks"]
```

## What it is responsible for

- Keep the first complete key saved for each provider reference.
- Use a shared database lock to coordinate changes to one connection profile.
- Record which private copy belongs to an operation so retries can check it.
- Confirm that a credential has disappeared before reporting its removal.
- Help callers detect private values copied into a reply.

## Processes it handles

1. **An admin saves a provider key.** The library writes a complete file before
   publishing it. A retry leaves an existing key untouched.
2. **A person connects a tool.** The library stores the credential and records
   the identity of the saved copy. The caller uses that identity when it saves
   the connection event.
3. **A worker cleans up a connection.** The worker supplies the identity of the
   copy to remove. The library checks it and confirms removal with a separate read.

## How to run or test it

From the repository root, run the file storage tests and the package type check.

```sh
nice -n 10 npx vitest run libs/secrets/test
nice -n 10 npm run typecheck -w libs/secrets
```

Load the private settings from a mounted file when the installation provides one.

```ts
import { connectionCustodyFromFile } from '@opencrane/secrets';

const custody = await connectionCustodyFromFile('/run/secrets/connection-custody.json');
```

## Where to read more

- [Storage and recovery rules](README.robot.md) explain how retries work.
- [Models](../models/README.md) checks whether a caller can use a connection.
- [Background workers](../../apps/ops/README.md) handle cleanup after saved changes.
- [Personal key requests](../../docs/api/personal-keys.md) explain how the server handles keys.
