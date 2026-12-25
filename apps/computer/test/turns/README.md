# Assistant turns

Check the model, tools, workspace results and stop behaviour of an admitted turn.

## What it is responsible for

The grant selects a model and controls when execution can start. The journal records
completion or interruption for Server to replay.

## Main files

- [Preparing turn input](input/README.md)
- [Artifacts](artifacts.test.ts)
- [Turn model](turn-model.test.ts)
- [Turn runner artifacts](turn-runner-artifacts.test.ts)
- [Turn stop](turn-stop.test.ts)
- [Turn tools](turn-tools.test.ts)

## How it connects

Follow the checks into [the turns code](../../src/turns/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns
```
