# Assistant turns

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Assistant turns

**Running an assistant's turn**

Admit the turn with a grant → **Run it with the chosen model** → Record completion or interruption

Once a turn is admitted, its grant selects the model and controls when work can start. These
checks follow the turn through its tools, workspace results and any request to stop. A
failure could mean that work begins too early, uses the wrong model, loses a result or
records an interrupted turn incorrectly.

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

Server replays the journal's record of completion or interruption, so these checks help
developers confirm that the record matches what happened.

Follow the checks into [the turns code](../../src/turns/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns
```
