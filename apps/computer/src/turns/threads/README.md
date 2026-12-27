# Codex threads

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Codex threads

**Answering a chat message**

Choose the Codex process → **Reuse or load the thread** → Answer requests during the turn

A returning conversation may already be loaded, but its instructions or tools could have
changed since the last message. This step decides whether the assistant can continue with
that chat or needs a new session. It also tracks threads prepared for unattended work.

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

The turn runner uses the chosen thread to start a turn. Restricted work uses a separate
connection supplied by its private session.

The [runner](../README.md) starts each turn. The [private session](../../private/README.md)
supplies the separate connection for restricted work.

### Business logic

```mermaid
flowchart TD
  decision{"Loaded chat still suitable?"} -->|Yes| yesPath["Reuse the chat"]
  decision -->|No| noPath["Start a new session"]
```

- Each tool registration ties together the conversation, the turn and its tools.
- Private loads must also match the current Computer and input generations.
- A request from Codex must be allowed by the current session.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/threads/thread-loads.test.ts
```
