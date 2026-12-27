# Workspace output

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Workspace output

**Checking command results**

Receive output in pieces → **Check its size and format** → Show it in the terminal

A command's result can arrive in several pieces and may be very large. These tests check
that the pieces are read correctly and kept within size limits before reaching the workspace
or desktop. A failure could mean garbled results, missing text or output that exceeds its
limit.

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

Maintainers use these results to check the executor code that passes command output to the
workspace and terminal.

Follow the checks into [the executor code](../../src/executor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/output
```
