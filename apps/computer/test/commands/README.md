# Command privacy

Keep credentials out of command labels and check the licence of the redaction library.

## What it is responsible for

A report may include a safe command label. Original arguments and credentials stay out of
the label.

## Main files

- [Command label](command-label.test.ts)
- [Command redaction](command-redaction.test.ts)
- [Command redaction licences](command-redaction-licences.test.ts)

## How it connects

Follow the checks into [the reports code](../../src/reports/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/commands
```
