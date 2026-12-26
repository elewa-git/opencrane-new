# Workspace file metadata

Keep file descriptions separate from the bytes exchanged with the executor.

## What it is responsible for

An incoming attachment needs its conversation, upload identity and expected
digest. An outgoing file can instead carry the reason it could not be sent.

## Main files

[File descriptions](files.types.ts) identify the checked upload and the
scanner results a turn can report.

## How it connects

The [receiver](../files.ts) checks the upload before writing bytes. The
[scanner reader](../artifacts.ts) checks outgoing files before they enter
the [turn journal](../../reports/report-journal.ts).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/turns/turn-runner-artifacts.test.ts
```
