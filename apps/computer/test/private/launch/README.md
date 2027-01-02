# Starting a private Codex process

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Private session lifecycle](../README.md) › Starting a private Codex process

**Running private work on an assistant's computer**

Choose the private settings → **Start Codex with those limits** → Answer requests the session cannot handle

Before a private session begins, the Computer decides which tools are switched off, which
files stay private and how much temporary storage is available. These checks inspect those
choices and the reply Codex receives when a request cannot be handled. A failure could mean
that a session starts with the wrong limits or that Codex receives the wrong reply.

## What it is responsible for

Check which tools are disabled, which files stay private and how Codex receives a
reply when the session cannot handle a request.

## Main files

[Private Codex tests](private-codex.test.ts) check the launch arguments, sandbox
storage limits and replies over a pair of streams.

## How it connects

The tests call the Computer's Codex client and supply a pair of streams in place of a
running model, so they check settings and replies without a real conversation.

The [Computer's Codex client](../../../src/codex/README.md) owns the process
settings. The tests supply the streams in place of a running model.

## How to run or test it

Run `nice -n 10 npx vitest run apps/computer/test/private/launch/` from the repository root.
