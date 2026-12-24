# Codex threads

Choose when an assistant can reuse a loaded chat and when it needs a new session.

## What it is responsible for

Check which instructions and tools belong to a thread, including threads prepared for
unattended work.

## Main files

- [routine-threads.ts](routine-threads.ts) tracks prepared threads and their ownership.
- [thread-loads.ts](thread-loads.ts) loads and unloads threads as instructions change.
- [native-requests.ts](native-requests.ts) answers native requests allowed by the current session.

## How it connects

The [runner](../README.md) starts each turn. The [private session](../../private/README.md)
supplies the separate connection for restricted work.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/thread-loads.test.ts
```
