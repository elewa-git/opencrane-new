# Computer installation

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Computer installation

**Checking a Computer installation**

Take the installed Computer image → **Check packages and document tools** → Start without fetching dependencies

A Computer should start with everything it needs already installed. These tests check its
packages, the time limit on package downloads and the document tools used from the desktop.
A failure could mean a missing dependency, a download that overruns its deadline or a
document tool that the desktop user cannot run.

## What it is responsible for

The installed runtime must start without fetching missing dependencies. The image checks
also exercise the document tools as the desktop user.

## Main files

- [Apt timeout](apt-timeout.test.ts)
- [Codex install](codex-install.test.ts)
- [Document tools native](document-tools-native.test.ts)
- [Execution inventory](execution-inventory.test.ts)
- [Record id runtime](record-id-runtime.test.ts)

## How it connects

Maintainers use these results to check the installed image and the supervisor code that
depends on it.

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation
```
