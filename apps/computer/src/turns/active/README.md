# Active turns

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Assistant turns](../README.md) › Active turns

**Getting a reply from an assistant**

A turn starts in a conversation → **Incoming messages are matched to it** → The finished turn is removed

Server refers to work by its conversation, while Codex refers to it by a thread. This code
remembers both, so a stop request or a permission reaches the right running turn. After a
restart, it also helps settle turns that were left unfinished.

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

The turn runner owns this record for the life of the bridge, and the report journal keeps
reports across restarts.

The [turn runner](../turn-runner.ts) owns this state for the life of the bridge.
The [report journal](../../reports/report-journal.ts) keeps reports across restarts.

### Business logic

```mermaid
flowchart TD
  decision{"Had the turn finished before the restart?"} -->|Yes| yesPath["Keep its outcome"]
  decision -->|No| noPath["Check whether it must be failed"]
```

- A grant must match its report sequence and model name.
- Renewals that receive no answer expire.
- After a restart, the computer recognises finished turns and decides which unfinished turns
  it must report as failed.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npx vitest run apps/computer/test/turns/turn-model.test.ts
```
