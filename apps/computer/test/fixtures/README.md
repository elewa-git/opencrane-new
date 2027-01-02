# Recorded Codex inputs

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Recorded Codex inputs

**Checking the assistant computer**

Record a Codex message → **Replay it in a test** → Compare the expected result

Some situations are hard to recreate on demand, such as Codex pausing for approval or a
process starting during shutdown. These saved examples let tests replay them. If a replay
fails after an upgrade, the version in the filename helps show whether the message format
has changed.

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

The computer tests load these examples and assert the expected result, while separate
support code runs sessions and reads their output.

The [computer tests](../README.md) assert the expected result. Reusable code
for running a session and reading the output belongs in [support](../support/README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/approvals/native-requests.test.ts
```
