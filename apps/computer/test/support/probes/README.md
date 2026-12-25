# Checks inside a Computer image

These programs verify that a built Computer can produce documents and read delayed output.

## What it is responsible for

Run small programs in the same workspace as the assistant. Test the installed
tools and the real executor without including these programs in the image.

## Main files

- [document-tools-probe.ts](document-tools-probe.ts) creates and opens a slide deck.
- [native-output-probe.ts](native-output-probe.ts) makes output arrive after an empty read.

## How it connects

[Document tests](../../installation/document-tools-native.test.ts) choose the shell and interpreter.
[Output tests](../../output/workspace-native-output.test.ts) choose when to read from the executor.

## How to run or test it

Set `COMPUTER_TEST_IMAGE` to a locally built [Computer image](../../../README.robot.md).
From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation/document-tools-native.test.ts
```
