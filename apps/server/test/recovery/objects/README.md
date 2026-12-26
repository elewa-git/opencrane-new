# Restoring files

Exercise the file store that receives restored content.

## What it is responsible for

Check the temporary object store and restored file contents without exposing private paths
or access keys.

## Main files

- [disposable-object-target.test.ts](disposable-object-target.test.ts)
- [object-restore.test.ts](object-restore.test.ts)

## How it connects

[Storage fixtures](../../support/recovery/README.md) isolate each restore and release the
temporary resources afterwards.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/recovery/objects
```
