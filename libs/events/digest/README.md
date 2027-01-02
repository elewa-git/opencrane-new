# Saved request and file digests

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Saved request and file digests

**Comparing files, commands and receipts**

Supply checked bytes or text → **Compute repeatable SHA-256 digest** → Compare identities across readers

## What this is

Services need a reliable way to confirm they saw the exact same file, signed command or
installation receipt. This package turns supplied bytes or text into a repeatable short
digest in memory without loading the event registry. Every calculation runs locally while
callers handle access checks and record storage.

## Where it fits

In [Events](../README.md), the [Computer](../../../apps/computer/src/files/files.ts) checks file bytes.
[Auth](../../auth/tokens/src/command-capability.ts) checks the command covered by a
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

### Business logic

- Signed commands keep the field order from JavaScript's JSON encoding, and installation
  receipts keep their required prefix.
- Tool arguments whose numbers must keep their original spelling should pass through the
  lossless JSON reader before comparison.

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
