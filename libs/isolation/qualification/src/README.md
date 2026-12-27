# Installation identity checks

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Isolation](../../README.md) › [Installation checks for private Memory](../README.md) › Installation identity checks

Read the saved result → **Compare it with the running installation** → Confirm it before use

This folder holds the code that ties a saved privacy result to the current silo and its running services. Without that link, a pass from an earlier installation could be mistaken for a pass on this one.

## What it is responsible for

- Check the target and saved result files.
- Validate the replies from inspection commands.
- Confirm that the installation still matches the result.

## Main files

- [deployment.ts](deployment.ts) checks the running installation and event stream.
- [qualification-checks.ts](qualification-checks.ts) lists all required results.

## How it connects

Callers supply the silo and the commands that inspect it. The code here decides whether the replies match the saved result.

- The [collector](../../../../scripts/private-memory-qualification/README.md) provides the original measurements.
- [Server](../../../../apps/server/src/qualification/README.md) owns the commands that inspect Docker and run the supervised check.

## How to run or test it

Run the [fixture tests](../README.md#how-to-run-or-test-it) from the repository root.

For exact contracts and limits, read the [technical guide](../README.robot.md).
