# Checking the input to a Memory command

Check that the input to a Memory command matches the request and the facts
an assistant received.

## What it is responsible for

Check the request before passing it to a command. An assistant must have
received all the evidence it cites in the same turn.

## Main files

- [command-input.test.ts](command-input.test.ts) checks both request readers and
  direct commands. It verifies that the command receives the validator’s result.
- [evidence.test.ts](evidence.test.ts) matches the turn and every fact the
  assistant saw before a save, correction or deletion.

## How it connects

The tests supply input readers and examples of facts from a turn.
[Recovery tests](../../command-recovery/test/README.md) cover retries after a lost reply.
[Change access tests](../../change-access/test/README.md) cover permission refusals.
[Server tests](../../../../apps/server/test/memory/README.md) also cover
recovery with the event store and database running.

## How to run or test it

Run from the repository root. These tests do not start any services.

```sh
nice -n 10 npm test -- libs/memory/changes/test
```
