# Workspace output

Bound process output, parse its JSON and check how it reaches the terminal.

## What it is responsible for

A command result can arrive in pieces. The examples check parsing and size limits before
output reaches the workspace or desktop.

## Main files

- [Json](json.test.ts)
- [Executor output](executor-output.test.ts)
- [Workspace native output](workspace-native-output.test.ts)
- [Workspace output](workspace-output.test.ts)
- [Terminal native](terminal-native.test.ts)

## How it connects

Follow the checks into [the executor code](../../src/executor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/output
```
