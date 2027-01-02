# Choosing a session for a turn

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Choosing a session for a turn

**Answering a chat message**

Check the turn is admitted → **Choose its Codex process** → Load the conversation thread

A follow-up in an ongoing chat can continue where it left off, while restricted work needs a
process of its own. This step picks the right Codex process for each turn and makes sure
later requests reach the same place.

## What it is responsible for

A persistent conversation can reuse a loaded thread. An isolated turn must use
its own private process. A prepared turn can take only its reserved process.
When the process exits, the Computer reports that exit against the original turn.

## Main files

[Turn sessions](turn-sessions.ts) selects a connection, prepares a thread and reports
process closure. It releases a private session even if unloading the thread fails.
[Session controls](sessions.types.ts) describe the operations available during
thread preparation and process cleanup.

## How it connects

The turn runner checks admission first, and the thread loaders then set up the authorised
tools in the selected session.

The [runner](../turn-runner.ts) checks admission. The [thread loaders](../threads/README.md)
set up authorised tools. [Private Recall](../../private/private-recall.ts) checks
the grant for a Memory request before loading data in the isolated process.

### Business logic

```mermaid
flowchart TD
  decision{"Isolated turn?"} -->|Yes| yesPath["Use its own private process"]
  decision -->|No| noPath["Reuse or load its thread"]
```

- A persistent conversation can reuse a loaded thread, while an isolated turn must have its
  own private process.
- A prepared turn can take only the process reserved for it.
- If a process exits, the Computer reports that against the original turn. A private session
  is released even when unloading its thread fails.

## How to run or test it

From the repository root, check thread ownership, cleanup and Memory isolation.

```sh
nice -n 10 npx vitest run apps/computer/test/threads apps/computer/test/recall
```
