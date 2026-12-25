# Recall preparation

Check the approved catalogue before delivering private context to a turn.

## What it is responsible for

The Computer sends a receipt before it receives private tools. A mismatch must prevent the
new thread using them.

## Main files

- [Private recall catalogue](private-recall-catalogue.test.ts)
- [Private recall preflight](private-recall-preflight.test.ts)
- [Private recall runner](private-recall-runner.test.ts)

Local helpers include [private-recall-preflight-fixture.ts](private-recall-preflight-fixture.ts).

## How it connects

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/recall
```
