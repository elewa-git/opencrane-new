# Workspace file metadata

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Files in the workspace](../README.md) › Workspace file metadata

**Sharing files with an assistant**

An attachment or finished file appears → **Its description is checked** → The file is received or reported

The computer needs a clear description of a file before handling it. An incoming attachment
names its conversation, its upload and a fingerprint that its contents should match. A
description of an outgoing file can instead give the reason it could not be sent.

## What it is responsible for

An incoming attachment needs its conversation, upload identity and expected
digest. An outgoing file can instead carry the reason it could not be sent.

## Main files

[File descriptions](files.types.ts) identify the checked upload and the
scanner results a turn can report.

## How it connects

The receiver checks an upload before writing it, and the scanner reader checks outgoing
files before they enter the turn journal.

The [receiver](../files.ts) checks the upload before writing bytes. The
[scanner reader](../artifacts.ts) checks outgoing files before they enter
the [turn journal](../../reports/report-journal.ts).

### Business logic

- File descriptions stay separate from the bytes exchanged with the executor.
- An outgoing file that cannot be sent can report the reason.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/turns/turn-runner-artifacts.test.ts
```
