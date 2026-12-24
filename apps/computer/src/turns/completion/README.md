# Turn completion

Keep the Computer's final report in step with the work Codex actually finished.

## What it is responsible for

Check the conversation and native turn before accepting a result. A stop or refusal must
still take effect while the Computer is looking for files to return to the conversation.

## Main files

[Completion types](completion.types.ts) describe the active work a notification can see
and the operations it can request from the runner.

## How it connects

The [turn runner](../turn-runner.ts) controls access to the thread.
[Turn reports](../active/turn-reports.ts) record the outcome in the Computer journal.
Server can replay those reports when the connection resumes.

## How to run or test it

Run the completion, command ordering and stop cases from the repository root.

```sh
nice -n 10 npx vitest run apps/computer/test/turns apps/computer/test/approvals/tool-reports.test.ts
```
