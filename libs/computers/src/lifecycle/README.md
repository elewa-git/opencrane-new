# Computer activity

An assistant’s computer can pause after a period without work.

## What it is responsible for

Track open turns and recent activity. Allow a new member time to start a first chat.

## Main files

- [computer-activity.ts](computer-activity.ts) records activity and checks for idle time.

## How it connects

[Ops](../../../../apps/ops/README.md) reads the events, supplies the idle period and
decides when to request a pause.

## How to run or test it

Run from the repository root with the NATS test server available.

```sh
nice -n 10 npm test -- apps/ops/test/idle.test.ts
```
