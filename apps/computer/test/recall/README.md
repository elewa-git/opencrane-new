# Recall preparation

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Recall preparation

**Using Memory in a private turn**

Receive the approved catalogue → **Send a receipt and compare details** → Release private tools to the thread

Before an assistant can use private context, the Computer must show that it holds the
approved catalogue for that turn. It sends a receipt first and receives the private tools
afterwards. These checks cover that exchange, and a failure could mean that a new thread
gains private tools despite a mismatch.

## What it is responsible for

The Computer sends a receipt before it receives private tools. A mismatch must prevent the
new thread using them.

## Main files

- [Private recall catalogue](private-recall-catalogue.test.ts)
- [Private recall preflight](private-recall-preflight.test.ts)
- [Private recall runner](private-recall-runner.test.ts)

Local helpers include [private-recall-preflight-fixture.ts](private-recall-preflight-fixture.ts).

## How it connects

Developers changing private recall use these checks to confirm that the catalogue, the early
checks and the runner still agree before any private context is delivered.

Follow the checks into [the private code](../../src/private/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/recall
```
