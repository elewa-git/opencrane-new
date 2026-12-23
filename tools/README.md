# Developer tools

These commands help developers run a coding task in a chosen worktree and check changes for
accidental secrets.

## What it is responsible for

Keep developer tools separate from the programs installed for customers. Review the worktree and
prompt before starting a coding job.

## Main files

- [fleet](fleet/README.md) documents the task launcher and the checks available before sharing changes.

## How it connects

The [repository checks](../scripts/README.md) validate code and documentation. The [installation
package](../infra/package/README.md) owns what runs on a customer machine.

See the [OpenCrane guide](../README.md) for the wider context.

## How to run or test it

Use the local scanner to check the changes before sharing them. Run this from the repository root.

```sh
tools/fleet/secret-scan.sh
```
