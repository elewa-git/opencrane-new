# File upload test services

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Server test fixtures](../README.md) › File upload test services

**Checking files before they are accepted**

Store an unscanned file → **Scan it for infection** → Check where the file ends up

Someone may upload an infected file, or the scanner may be unavailable when a file arrives.
These helpers start temporary file storage and a real virus scanner so tests can exercise
both situations. Unscanned files stay separate from accepted ones, and the services are
removed when the calling test finishes.

## What it is responsible for

Keep unscanned files separate from accepted ones. Start MinIO and ClamAV
on ports assigned by Docker, issue a temporary bucket lease and remove
the services when the calling test finishes.

## Main files

- [Assistant reports](assistant-publication.ts) bind a published file to its bytes and
  distinguish the saved upload from its card in the conversation.
- [Upload services](upload-services.ts) creates both buckets, starts the
  scanner and returns the clients and cleanup operation.
- [Scanner connection](clamd.ts) sends the test file in chunks and distinguishes
  clean, infected and unavailable replies.

## How it connects

The upload suite uses the real storage client, while scanner checks can swap in an
unresponsive scanner, where a failure could mean that Server did not report the outage.

The [upload suite](../../files/delivery/upload.test.ts) uses the real file storage client.
The [scanner checks](../../files/delivery/file-scanner.test.ts) can substitute an unresponsive
daemon to verify that Server reports an outage.

## How to run or test it

Run the scanner checks from the repository root. The full upload suite
also needs Docker and the Computer test image.

```sh
nice -n 10 npm test -- apps/server/test/files/delivery/file-scanner.test.ts
```
