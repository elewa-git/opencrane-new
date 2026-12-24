# Conversation threads

Prepare, reuse and release threads across ordinary and unattended turns.

## What it is responsible for

A session may reuse an existing thread only with the right conversation and permissions.
These checks also cover release after a refusal.

## Main files

- [Routine threads](routine-threads.test.ts)
- [Session refusals](session-refusals.test.ts)
- [Session runner outcomes](session-runner-outcomes.test.ts)
- [Thread load lifecycle](thread-load-lifecycle.test.ts)
- [Thread loads](thread-loads.test.ts)

## How it connects

Follow the checks into [the threads code](../../src/turns/threads/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads
```
