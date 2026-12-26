# Saved request and file digests

## What this is

Identify saved requests, files and receipts from their exact bytes.
A digest is a short value that lets two readers check that they saw the same content.

## Where it fits

In [Events](../README.md), the [Computer](../../../apps/computer/src/files/files.ts) checks file bytes.
[Auth](../../auth/main/src/command-capability.ts) checks the command covered by a
signed pass. These callers share the same Node implementation without loading the
[event registry](../main/README.md). The Computer image includes only the digest
module from this package.

```mermaid
flowchart LR
  files["Computer files"] -.-> digest["Saved digests"]
  commands["Auth commands"] -.-> digest
  reader["Tool JSON reader"] -.-> digest
  digest -.-> crypto["Node crypto"]
```

## What it is responsible for

- Give a file or string the same SHA-256 digest each time.
- Preserve field order for signed commands that use JavaScript’s JSON encoding.
- Keep the prefix used by installation receipts.

## Processes it handles

A caller supplies the bytes it checked. The calculation runs in memory.
The caller still checks access and saves any record. Use the
[lossless JSON reader](../json/README.md) when comparing tool arguments
whose numbers must keep their original spelling.

## How to run or test it

Read the same text and bytes in Node.

```ts
import { sha256Hex } from '@opencrane/events-digest';

const bytes = new TextEncoder().encode('abc');
const sameDigest = sha256Hex(bytes) === sha256Hex('abc');
```

Run the checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-digest
nice -n 10 npx vitest run --maxWorkers=1 libs/events/digest/test
```

## Where to read more

See the [digest formats](README.robot.md), [source guide](src/README.md)
and [compatibility tests](test/README.md).
