# Backing up and restoring files

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Recovery checks](../README.md) › Backing up and restoring files

**Recovering an installation from a backup**

Upload a file → **Back up and restore its contents** → Read the restored file

An organisation that restores from a backup expects its uploaded files to come back intact.
These tests follow a file from upload, through an encrypted backup, to a restore. A failure
could mean that a needed file was missing, damaged contents were accepted or a private path
or access key was exposed.

## What it is responsible for

Check that a backup includes each file referenced by saved events and leaves out
unrelated files. Refuse incomplete archives and changed contents. Keep private
paths and access keys out of the descriptor.

## Main files

- [disposable-object-target.test.ts](disposable-object-target.test.ts)
- [Backup checks](object-backup.test.ts) exercise the archive and the refusal cases.
- [object-restore.test.ts](object-restore.test.ts)

## How it connects

Each restore uses its own temporary storage, which is released afterwards, while the upload
service keeps the original files in a separate store.

[Storage fixtures](../../support/recovery/README.md) isolate each restore and release the
temporary resources afterwards. [Upload services](../../support/uploads/README.md)
provide a separate object store for the source files.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery/objects
```
