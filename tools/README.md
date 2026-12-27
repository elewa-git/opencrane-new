# Developer tools

[OpenCrane](../README.md) › Tools

**Preparing a code change**

Review the worktree and prompt → **Run the coding task** → Scan changes for secrets

A coding task can touch the wrong files or leave a password in the changes. These tools help
developers run a task in a chosen worktree and look for accidental secrets before sharing
the result. They stay separate from the programs installed for customers.

## What it is responsible for

Keep developer tools separate from the programs installed for customers. Review the worktree and
prompt before starting a coding job.

## Main files

- [fleet](fleet/README.md) documents the task launcher and the checks available before sharing changes.

## How it connects

Developers run these tools themselves and use the scan results to decide whether their
changes are ready to share.

The [repository checks](../scripts/README.md) validate code and documentation. The [installation
package](../infra/package/README.md) owns what runs on a customer machine.

See the [OpenCrane guide](../README.md) for the wider context.

### Business logic

```mermaid
flowchart TD
  decision{"Did the scan find a secret?"} -->|Yes| yesPath["Remove it before sharing"]
  decision -->|No| noPath["Continue to repository checks"]
```

- Changes should be scanned for secrets before anyone shares them.

## How to run or test it

Use the local scanner to check the changes before sharing them. Run this from the repository root.

```sh
tools/fleet/secret-scan.sh
```
