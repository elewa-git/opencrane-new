# Shared file examples

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Shared test fixtures](../README.md) › Shared file examples

**Testing shared documents**

Create the example PDF → **Upload it through OpenCrane** → Compare the downloaded copy

A document should come back from OpenCrane exactly as it went in. This folder makes one
small PDF, including text that an assistant can be asked to find. When a downloaded copy
differs from a fresh one, the test has found a change somewhere along the file's journey.

## What it is responsible for

Create a small PDF in memory. Upload, scanning, storage and download stay
with the caller and the application it exercises.

## Main files

The [PDF builder](src/upload-pdf.ts) accepts a short line of text and
returns the document as a Node buffer. See the [source guide](src/README.md)
for the supported input.

## How it connects

Server and browser tests upload the document through the same route, while the application
under test handles scanning, storage and download.

[Server uploads](../../../apps/server/test/files/delivery/upload.test.ts) and
[browser uploads](../../../infra/dev-stack/browser-upload.ts) send the bytes
through the same API. The browser can compare a download with a fresh copy.

## How to run or test it

Check the PDF preview from the repository root with Chromium installed.

```sh
nice -n 10 node --test infra/dev-stack/web-development.test.mjs
```
