# Checks inside a Computer image

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer test helpers](../README.md) › Checks inside a Computer image

**Checking a Computer image before use**

Choose a built Computer image → **Create slides and delay some output** → Check the document and later reads

A built Computer should be able to produce a document and keep reading when a command's
output arrives late. These small programs try both inside the assistant's workspace, using
the installed tools and real executor. A failure could mean that the assistant cannot create
a usable slide deck or misses output after an empty read.

## What it is responsible for

Run small programs in the same workspace as the assistant. Test the installed
tools and the real executor without including these programs in the image.

## Main files

- [document-tools-probe.ts](document-tools-probe.ts) creates and opens a slide deck.
- [native-output-probe.ts](native-output-probe.ts) makes output arrive after an empty read.

## How it connects

The document tests choose the shell and interpreter, while the output tests decide when to
read from the executor.

[Document tests](../../installation/document-tools-native.test.ts) choose the shell and interpreter.
[Output tests](../../output/workspace-native-output.test.ts) choose when to read from the executor.

### Business logic

- The programs run against the image and are never included in it.

## How to run or test it

Set `COMPUTER_TEST_IMAGE` to a locally built [Computer image](../../../README.robot.md).
From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation/document-tools-native.test.ts
```
