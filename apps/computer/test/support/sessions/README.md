# Session fixtures

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer test helpers](../README.md) › Session fixtures

**Testing an assistant's turn**

Prepare a controlled turn → **Deliver its output in batches** → Check the reports and final result

Command output often reaches the Computer in several pieces, and a turn must still end with
the right report. These helpers create a controlled turn, simulate the output and collect
what was reported. When a test using them fails, output may have gone missing or a turn may
have been given the wrong outcome.

## What it is responsible for

Build a controlled turn, collect reports and simulate the way the executor
delivers output over several reads. The real runner decides when the turn ends.

## Main files

- [private-connection.ts](private-connection.ts) identifies only the private executor socket.
- [session-record.ts](session-record.ts) checks the instructions given to a session.
- [session-runner-fixture.ts](session-runner-fixture.ts) records reports from the turn runner.
- [turn-parser.ts](turn-parser.ts) checks tool offers with the computer's parser.
- [workspace-output-executor.ts](workspace-output-executor.ts) returns chosen output batches.

## How it connects

Session outcome tests use the helpers to exercise the runner, and workspace output tests use
them to check which bytes reach the caller.

[Session outcomes](../../threads/session-runner-outcomes.test.ts) exercise the runner.
[Workspace output](../../output/workspace-output.test.ts) checks which bytes reach the caller.

### Business logic

- Output is simulated, while the real runner decides when the turn ends.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/session-runner-outcomes.test.ts
```
