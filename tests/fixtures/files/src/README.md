# PDF test document

[OpenCrane](../../../../README.md) › [Tests](../../../README.md) › [Shared test fixtures](../../README.md) › [Shared file examples](../README.md) › PDF test document

**Testing shared documents**

Choose a line of text → **Build a one-page PDF** → Hand it to a file test

File tests need a real document with a fact they already know. This code builds a repeatable
single-page PDF, with a project code as its default text. A test can supply another short
line when it needs a different fact, using plain ASCII characters without brackets or
backslashes.

## What it is responsible for

Write a text stream, a page and the offsets that let a PDF reader locate them.
Use short, plain ASCII text without parentheses or backslashes.

## Main files

[upload-pdf.ts](upload-pdf.ts) puts a project code in the document by default.
Callers can supply their own line when they need a different fact.

## How it connects

Upload, preview and model checks receive the finished document as bytes and decide what to
do with it.

The [shared file examples](../README.md) are used by upload, preview and
model checks. This function only returns bytes.

<details>
<summary>Technical details</summary>

Make a repeatable, single-page file without a PDF library or an external service.

</details>

## How to run or test it

Run the development website test with Chromium installed.

```sh
nice -n 10 node --test infra/dev-stack/web-development.test.mjs
```
