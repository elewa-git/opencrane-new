# Active turns

Match a message from Server or Codex to work still running on this Computer.

## What it is responsible for

A turn starts in a conversation. Once Codex assigns a thread, notifications refer to
that thread. The bridge must keep both identifiers while a stop or grant is pending.

## Main files

- [Active turns](active-turns.ts) finds work by conversation and removes finished turns.
- [Grant requests](grant-requests.ts) waits for Server to accept or refuse the matching
  report sequence and expires unanswered renewals.
- [Grant reader](grant.ts) checks the model name before accepting a Server grant.
- [Turn reports](turn-reports.ts) decides which turns already finished and which ones
  the Computer must fail after a restart.
- [Runner state](runner.types.ts) describes the pending grants, running turns and private
  processes that belong to one bridge.

## How it connects

The [turn runner](../turn-runner.ts) owns this state for the life of the bridge.
The [report journal](../../reports/report-journal.ts) keeps reports across restarts.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-model.test.ts
```
