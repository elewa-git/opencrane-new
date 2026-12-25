# Starting a private Codex process

Check the configuration and temporary storage the Computer gives a private session.

## What it is responsible for

Check which tools are disabled, which files stay private and how Codex receives a
reply when the session cannot handle a request.

## Main files

[Private Codex tests](private-codex.test.ts) check the launch arguments, sandbox
storage limits and replies over a pair of streams.

## How it connects

The [Computer's Codex client](../../../src/codex/README.md) owns the process
settings. The tests supply the streams in place of a running model.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/private/launch/` from the repository root.
