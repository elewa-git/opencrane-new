# Private files

## What this is

Save a complete private file once and preserve the first copy when a caller retries.
An interruption while saving a key must leave readers with either the first
complete value or no file. A retry may supply different bytes.

## Where it fits

The [Secrets domain](../README.md) keeps private data out of the event log.
[Server](../../../apps/server/src/providers/routes.ts) saves provider keys and
[Models](../../models/main/src/admission/providers/decision-provider.ts)
reads them for approved calls. [Connection storage](../main/README.md) uses
separate directories for encrypted grants and recovery records.
The caller checks access and decides which reference is active.

```mermaid
flowchart LR
  server["Server<br/>provider settings"] -->|save key| files["Private files"]
  models["Models"] -->|read by reference| files
  custody["Connection storage"] -->|grants and journal entries| files
  files -->|link completed file| disk["Private directory"]
```

## What it is responsible for

- Refuse a reference that cannot safely name a provider file.
- Write a private temporary file before linking it to the requested name.
- Keep the first complete copy, even when the caller loses the reply.
- Recognise a missing file so the caller can decide whether absence is allowed.
- Allow the caller to repeat a removal after the file has gone.

## Processes it handles

**Saving a key.** Server chooses a reference. A second attempt with the same
reference leaves the first complete file in place. The file store never reads
the existing key to make that decision.

**Recovering a connection.** The connection journal uses the same file operation
for records that identify a pending change. The journal decides whether the
change can be resumed. This library never calls an MCP or reads a member session.

## How to run or test it

Run at the repository root with a local filesystem that supports hard links.

```sh
nice -n 10 npm run typecheck -w @opencrane/secrets-files
nice -n 10 npx vitest run libs/secrets/files/test
```

A caller supplies the private directory for its kind of record.

```ts
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';

const files = providerSecrets('/var/lib/opencrane/provider-secrets/keys');
```

## Where to read more

- [Reference format and permissions](README.robot.md) describes the file rules.
- [Storage operations](src/README.md) explains how the final file becomes visible.
- [Retry tests](test/README.md) describe the two competing writes.
