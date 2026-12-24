# PDF test document

Make a repeatable, single-page file without a PDF library or an external service.

## What it is responsible for

Write a text stream, a page and the offsets that let a PDF reader locate them.
Use short, plain ASCII text without parentheses or backslashes.

## Main files

[upload-pdf.ts](upload-pdf.ts) puts a project code in the document by default.
Callers can supply their own line when they need a different fact.

## How it connects

The [shared file examples](../README.md) are used by upload, preview and
model checks. This function only returns bytes.

## How to run or test it

Run the development website test with Chromium installed.

```sh
nice -n 10 node --test infra/dev-stack/web-development.test.mjs
```
