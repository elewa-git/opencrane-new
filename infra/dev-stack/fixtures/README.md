# Demo supplier document

[OpenCrane](../../../README.md) › [Infrastructure](../../README.md) › [Development stack](../README.md) › Demo supplier document

**Testing file uploads**

Prepare the sample document → **Upload it in the demo** → Compare the bytes sent

Testing an upload is easier when everyone starts with the same file. A made-up supplier PDF
gives the file upload journey a known name and known contents. A test can then tell whether
the right document was prepared and sent.

## What it is responsible for

Keep the sample document alongside the journey that uses it. If it changes, check the expected
filename and the text the demo expects to find.

## Main files

- [`supplier.pdf`](supplier.pdf) provides the input for the supplier document upload.

## How it connects

The demo preparation code reads the PDF, and its test compares the name and contents with
the upload. A failure can mean that the wrong name or contents were sent. Anyone changing
the PDF should also check the expected filename and the text the demo looks for.

The [demo preparation code](../demo-prepare.ts) reads the file. The [preparation
test](../demo-prepare.test.ts) checks its name and contents against the upload. The
[server](../../../apps/server/README.md) owns the upload handler.

See the [dev-stack guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 node --experimental-strip-types --test infra/dev-stack/demo-prepare.test.ts
```
