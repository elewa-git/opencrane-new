# File requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › File requests

**Sharing a file**

Upload a file → **Inspect the file** → Deliver or download it

Files pass through inspection before a person or an assistant can use them. These tests
follow that journey from upload to delivery, including files an assistant shares back to a
conversation. A failure could mean a refused file becomes available, or a scanner fault is
wrongly reported as a problem with the person's file.

## What it is responsible for

Check the reply to a refused file separately from failures in the scanner or the object
store. Follow files shared by an assistant back to their conversation and download link.

## Main files

- [Assistant file publication](publication/README.md)
- [File delivery and storage](delivery/README.md)
- [Upload requests](requests/README.md)

## How it connects

The tests call Server's file routes using a test object store and scanner, then check the
reply and the resulting download link.

[Upload fixtures](../support/uploads/README.md) provide the object store and scanner used by
the file routes.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/files
```
