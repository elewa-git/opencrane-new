# Choosing a session for a turn

Choose the Codex process that can run a turn and receive its follow-up requests.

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

The [runner](../turn-runner.ts) checks admission. The [thread loaders](../threads/README.md)
set up authorised tools. [Private Recall](../../private/private-recall.ts) checks
the grant for a Memory request before loading data in the isolated process.

## How to run or test it

From the repository root, check thread ownership, cleanup and Memory isolation.

```sh
nice -n 10 npx vitest run apps/computer/test/threads apps/computer/test/recall
```
