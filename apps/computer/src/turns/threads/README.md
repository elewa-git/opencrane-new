# Codex threads

Choose when an assistant can reuse a loaded chat and when it needs a new session.

## What it is responsible for

Check which instructions and tools belong to a thread, including threads prepared for
unattended work. Each catalogue registration carries the conversation, turn and
tools together. Private loads also require the Computer and input generations.

## Main files

- [routine-threads.ts](routine-threads.ts) tracks prepared threads and their ownership.
- [routine-threads.types.ts](routine-threads.types.ts) describes the isolated child connection.
- [thread-loads.ts](thread-loads.ts) loads and unloads threads as instructions change.
- [thread-loads.types.ts](thread-loads.types.ts) binds permissions and tools to a thread.
- [Load configuration](loading/README.md) matches server permissions with thread instructions.
- [native-requests.ts](native-requests.ts) answers native requests allowed by the current session.

## How it connects

The [runner](../README.md) starts each turn. The [private session](../../private/README.md)
supplies the separate connection for restricted work.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/thread-loads.test.ts
```
