# Checking what an assistant received

Verify that an assistant can cite only the facts received in its turn.

## What it is responsible for

Check the turn and supporting facts before a save, correction or deletion.

## Main files

[Evidence tests](evidence.test.ts) compare the request to the supporting
facts recorded for the turn.

## How it connects

[Agent writes](../src/agent/README.md) checks the turn.
[Write admission tests](../../write-admission/test/README.md) cover input
validation. [Recovery tests](../../command-recovery/test/README.md)
cover retries after a lost reply.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npx vitest run libs/memory/changes/test
```
