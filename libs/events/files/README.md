# File events and delivery messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › File events and delivery messages

**Sharing a file with an assistant**

Record the scanned upload → **Send the file to the Computer** → Record the delivery result

## What this is

A file can appear in a conversation before it has reached the assistant's Computer. This
package checks separate records for those two moments. Readers can then tell whether a file
is available, delivered or refused.

## Where it fits

Within [Events](../README.md), this package defines the records used by
[File submission](../../files/submission/README.md) and the
[registry](../main/src/registry.ts). [Server](../../../apps/server/src/files/delivery.ts)
and the [Computer](../../../apps/computer/src/files/files.ts) use the same transfer
messages. The Computer image includes only those messages from this package.

```mermaid
flowchart LR
  registry["Event registry"] -.-> records["File records"]
  submission["File submission"] -.-> records
  records -.-> fields["Event definitions and identifiers"]
  records -.-> names["Delivery messages"]
  server["Server"] -.-> names
  computer["Computer"] -.-> names
  server -->|file blocks and receipt| computer
```

### Business logic

- Server and Computer check access, move the bytes and save the receipt, because these
  checks only run in memory.

## What it is responsible for

- Check the file name, size, digest and storage reference of a scanned upload.
- Match workspace changes and refused files to the turn that reported them.
- Distinguish a file saved to the workspace from an existing copy kept by the Computer.

## Processes it handles

Server sends the file in blocks. The Computer checks its digest before reporting
the outcome. The callers check access, move the bytes and save the receipt.
The checks here run in memory and open no connection.

## How to run or test it

Read the outcome of a delivery that preserved the workspace copy.

```ts
import { fileDeliveredDataSchema } from '@opencrane/events-files';

const receipt = fileDeliveredDataSchema.parse({
  conversationId: 'room', fileId: 'notes', computerId: 'desk',
  sha256: 'a'.repeat(64), outcome: 'kept_existing',
});
```

Run these checks from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/events-files
nice -n 10 npx vitest run --maxWorkers=1 libs/events/files/test
```

## Where to read more

See the [wire and record formats](README.robot.md), [source guide](src/README.md)
and [file tests](test/README.md).
