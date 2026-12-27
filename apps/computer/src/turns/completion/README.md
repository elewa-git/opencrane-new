# Turn completion

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Turn completion

**Getting a reply from an assistant**

Codex says its work is finished → **The computer checks the turn and its files** → The final report reaches Server

A reply should be marked complete only when the work behind it is finished. This code
confirms which conversation and turn a result belongs to, then looks for new files to
return. Someone can still stop the turn during that search.

## What it is responsible for

Check the conversation and native turn before accepting a result. A stop or refusal must
still take effect while the Computer is looking for files to return to the conversation.

## Main files

[Turn notifications](turn-notifications.ts) hold later messages until command text has
been checked. They report a completed turn only after reading its new workspace files.
[Completion types](completion.types.ts) describe the active work a notification can see
and the operations it can request from the runner.

## How it connects

The turn runner controls access to the thread, and the recorded outcome can be replayed when
the connection resumes.

The [turn runner](../turn-runner.ts) controls access to the thread.
[Turn reports](../active/turn-reports.ts) record the outcome in the Computer journal.
Server can replay those reports when the connection resumes.

### Business logic

```mermaid
flowchart TD
  decision{"Was the turn stopped or refused?"} -->|Yes| yesPath["Apply the stop or refusal"]
  decision -->|No| noPath["Read new files, then report completion"]
```

- Later messages wait until command text has been checked.
- Completion is reported only after new workspace files have been read.
- A stop or refusal still takes effect while files are being collected.

## How to run or test it

Run the completion, command ordering and stop cases from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/turns apps/computer/test/approvals/tool-reports.test.ts
```
