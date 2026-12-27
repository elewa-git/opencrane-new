# Conversation threads

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Assistant computer tests](../README.md) › Conversation threads

**Continuing a conversation with an assistant**

Match the conversation and permissions → **Prepare or reuse its thread** → Release the thread afterwards

An assistant can continue in an existing thread when both the conversation and its
permissions match. These checks cover ordinary and unattended turns, and the release that
follows a refusal. A failure could mean that one conversation enters another's thread, a
session continues with the wrong permissions or a refused turn holds on to its thread.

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

Developers changing how the Computer loads threads use these results to check preparation,
reuse and release together.

Follow the checks into [the threads code](../../src/turns/threads/README.md).
See the [Computer test guide](../README.md) for shared fixtures and the
[Computer guide](../../README.md) for the installed runtime and its dependencies.

### Business logic

- Checks for unattended turns do not mean that scheduled routines are generally available.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads
```
