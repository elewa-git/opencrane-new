# Command privacy

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Command privacy

**Checking what chat reveals**

Run a command with secrets → **Build its safe label** → Inspect the reported text

When an assistant runs a command, the chat may show a short label describing it. These tests
check that credentials and original arguments stay out of that label. A failure could expose
a password to someone reading the chat. A separate check covers the licence of the library
that removes secrets.

## What it is responsible for

A report may include a safe command label. Original arguments and credentials stay out of
the label.

## Main files

- [Command label](command-label.test.ts)
- [Command redaction](command-redaction.test.ts)
- [Command redaction licences](command-redaction-licences.test.ts)

## How it connects

Maintainers use these results to check the reporting code that prepares command labels.

Follow the checks into [the reports code](../../src/reports/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/commands
```
