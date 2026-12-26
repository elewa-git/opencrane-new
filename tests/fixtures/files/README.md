# Shared file examples

Give Server, the development stack and the browser tests exactly the same
document, including the text an assistant needs to find.

## What it is responsible for

Create a small PDF in memory. Upload, scanning, storage and download stay
with the caller and the application it exercises.

## Main files

The [PDF builder](src/upload-pdf.ts) accepts a short line of text and
returns the document as a Node buffer. See the [source guide](src/README.md)
for the supported input.

## How it connects

[Server uploads](../../../apps/server/test/files/delivery/upload.test.ts) and
[browser uploads](../../../infra/dev-stack/browser-upload.ts) send the bytes
through the same API. The browser can compare a download with a fresh copy.

## How to run or test it

Check the PDF preview from the repository root with Chromium installed.

```sh
nice -n 10 node --test infra/dev-stack/web-development.test.mjs
```
