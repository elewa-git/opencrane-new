# Temporary desktop control

A short lease allows one session to send input while assistant work is paused.

## What it is responsible for

Check the lease and stop input when access or the lease expires. Keep work paused
when the computer cannot confirm that all pending input has finished.

## Main files

- [stop-executor.ts](stop-executor.ts) asks the supervisor to stop the selected turns.
- [options.ts](options.ts) identifies the exact computer, takeover and turns to stop.
- [writer-lease.ts](writer-lease.ts) saves lease changes and checks each writer session.

## How it connects

[Server](../../../../../apps/server/src/computers/README.md) supplies the access check.
The production switch for taking control remains off.

## How to run or test it

Run from the repository root with the NATS test server available.

```sh
nice -n 10 npx vitest run apps/server/test/writer-lease.test.ts
```
