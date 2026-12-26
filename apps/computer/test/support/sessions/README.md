# Session fixtures

Exercise a private session or check how a Computer reports a turn when output arrives in batches.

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

[Session outcomes](../../threads/session-runner-outcomes.test.ts) exercise the runner.
[Workspace output](../../output/workspace-output.test.ts) checks which bytes reach the caller.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/session-runner-outcomes.test.ts
```
