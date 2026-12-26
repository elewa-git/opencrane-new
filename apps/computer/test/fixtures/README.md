# Recorded Codex inputs

These examples let a test replay the messages Codex sends when it pauses for
approval or reloads a conversation.

## What it is responsible for

Keep the Codex version in the filename so changes in the upstream message
format can be checked against the version that produced each example. The
supervisor fixture also lets tests reproduce a process starting during shutdown.

## Main files

- [Approval hold](codex-0.159.2-approval-hold.json) captures an approval request.
- [Saved thread](codex-0.159.2-saved-thread.json) and [reload](codex-0.159.2-thread-reload.json) cover restoring a conversation.
- [thread-item-types.json](thread-item-types.json) lists the kinds of items that can appear in a thread.
- [supervisor-fork-race.ts](supervisor-fork-race.ts) reproduces the process race.

## How it connects

The [computer tests](../README.md) assert the expected result. Reusable code
for running a session and reading the output belongs in [support](../support/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals/native-requests.test.ts
```
