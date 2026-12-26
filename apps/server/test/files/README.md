# File requests

Follow a file from an upload request through inspection and delivery.

## What it is responsible for

Check the reply to a refused file separately from failures in the scanner or the object
store.

## Main files

- [File delivery and storage](delivery/README.md)
- [Upload requests](requests/README.md)

## How it connects

[Upload fixtures](../support/uploads/README.md) provide the object store and scanner used by
the file routes.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files
```
