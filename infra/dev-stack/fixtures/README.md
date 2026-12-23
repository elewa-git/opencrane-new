# Demo supplier document

The file upload journey needs a known document so a test can check the exact bytes sent to the
server.

## What it is responsible for

Keep the sample document alongside the journey that uses it. If it changes, check the expected
filename and the text the demo expects to find.

## Main files

- [`supplier.pdf`](supplier.pdf) provides the input for the supplier document upload.

## How it connects

The [demo preparation code](../demo-prepare.ts) reads the file. The [preparation
test](../demo-prepare.test.ts) checks its name and contents against the upload. The
[server](../../../apps/server/README.md) owns the upload handler.

See the [dev-stack guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 node --experimental-strip-types --test infra/dev-stack/demo-prepare.test.ts
```
