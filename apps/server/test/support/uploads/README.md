# File upload test services

Give Server tests a disposable object store and a scanner that accepts the
same byte stream as a deployed ClamAV daemon.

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

The [upload suite](../../files/delivery/upload.test.ts) uses the real file storage client.
The [scanner checks](../../files/delivery/file-scanner.test.ts) can substitute an unresponsive
daemon to verify that Server reports an outage.

## How to run or test it

Run the scanner checks from the repository root. The full upload suite
also needs Docker and the Computer test image.

```sh
nice -n 10 npm test -- apps/server/test/files/delivery/file-scanner.test.ts
```
