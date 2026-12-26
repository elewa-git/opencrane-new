# Codex messages

Name the messages that pass between a Computer and its Codex process.

## What it is responsible for

Distinguish requests from the updates that arrive as a result. Callers
still check the turn identity, permissions and message fields before using an update.

## Main files

[Requests](requests.ts) choose a turn or thread operation.
[Request fields](requests.types.ts) bind each operation to its permitted arguments.
[Reply checks](request-reply.ts) reject malformed JSON before a turn reads its reply.
[Notifications](methods.ts) name incoming updates, their items and the final turn states.
[Native requests](native.ts) identify local approvals and private Memory consent.

## How it connects

The [turn runner](../../turns/README.md) requests work and tracks the reply.
The [terminal](../../terminal/output/README.md) uses command updates to keep
its display in step with the work.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/terminal/terminal-mirror.test.ts
```
