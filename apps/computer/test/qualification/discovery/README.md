# Tool discovery in private sessions

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Tool discovery in private sessions

**Running private work on an assistant's computer**

Start a fresh private thread → **Compare its settings with visible tools** → Make the first private request

A private thread should see only the tools offered for its current turn. These checks look
at the installed client's settings and its actual tool list together, before the first
private request is made. A failure could mean that a private conversation can discover a
tool it was never offered, or cannot find one it needs.

## What it is responsible for

Check the native settings and actual tool list together. A private thread can load only
the tools offered for that turn.

## Main files

- [private-config-native.mjs](private-config-native.mjs) checks the private Codex configuration
  against the installed Computer proxy.
- [private-thread-load-native.mjs](private-thread-load-native.mjs) loads a tool list on a private
  thread and checks what Codex discovers.

## How it connects

The configuration tests run one probe inside the Computer image to check its settings, and a
second probe loads a tool list to see what Codex discovers.

The [configuration tests](../../sessions/codex-config.test.ts) mount the configuration probe as
`/app/test/private-config-native.mjs`. Its imports refer to the neighbouring `/app/src`
directory inside the container. The thread probe uses the repository mounted at `/repo`.

## How to run or test it

With the Computer test image available, run
`nice -n 10 npx vitest run apps/computer/test/sessions/codex-config.test.ts`.
