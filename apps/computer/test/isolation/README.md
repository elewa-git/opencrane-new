# Process isolation

Verify ancestry and refusal paths before trusting a native process.

## What it is responsible for

Private processes run under a different user. The tests check which process started a child
and what happens when a private run fails.

## Main files

- [Native ancestry](native-ancestry.test.ts)
- [Private fault](private-fault.test.ts)
- [Private result](private-result.test.ts)
- [Private codex launch](private-codex-launch.test.ts)

Local helpers include [native-ancestry-proof.ts](native-ancestry-proof.ts).

## How it connects

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/isolation
```
