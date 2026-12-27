# Test setup for repository checks

[OpenCrane](../../README.md) › [Scripts](../README.md) › Test setup for repository checks

**Testing repository check scripts**

Define a checker test case → **Prepare shared test repositories** → Verify expected check findings

Tests for scripts that compare proposed changes against earlier commits need small temporary
Git repositories with a known history, rather than touching a live repository. This folder
holds that shared test setup and reference permission handlers while each check keeps its
own test cases, keeping whole-stream, command, permission and routine tests consistent.

## What it is responsible for

Share setup for temporary repositories and the original permission handlers. Keep
each example change and expected finding in the test beside the checker.

## Main files

- [support](support/README.md) creates the starting commit and supplies sample tool handlers.

## How it connects

The [event read checks](../check-whole-stream-reads.test.mjs) use this shared setup, alongside
the permission and routine tests. [Command checks](../whole-stream-commands.test.mjs) use the
same read ledger to test exact transfers of the Welcome and member removal handlers. The
[README checks](../check-folder-readmes.test.mjs) initialise their own disposable Git repository
instead of using this shared setup. The [scanner helpers](../support/README.md) serve a separate
integration test.

See the [scripts guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm test -- scripts/check-folder-readmes.test.mjs scripts/check-whole-stream-reads.test.mjs
nice -n 10 npm test -- --maxWorkers=1 scripts/whole-stream-commands.test.mjs
```
