# Computer installation

Check installed packages, the package download deadline and native tools.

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

Follow the checks into [the supervisor code](../../src/supervisor/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/installation
```
