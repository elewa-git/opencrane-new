# Codex messages

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Inside an assistant computer](../../README.md) › [Codex session setup](../README.md) › Codex messages

**Getting a reply from an assistant**

The turn runner asks Codex for work → **Messages are named and checked** → The runner tracks progress and the reply

While Codex works, it sends replies, progress updates and requests for approval. This folder
gives each kind of message a clear name, so the computer can tell an answer from an update
that follows it.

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

The turn runner uses these names to request work and track replies, while the terminal uses
command updates to keep its display in step.

The [turn runner](../../turns/README.md) requests work and tracks the reply.
The [terminal](../../terminal/output/README.md) uses command updates to keep
its display in step with the work.

### Business logic

- Each operation accepts only its permitted arguments.
- Malformed replies are rejected before a turn reads them.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/terminal/terminal-mirror.test.ts
```
