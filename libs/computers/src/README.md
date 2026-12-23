# Computer activity and desktop views

These operations decide when a computer can pause and which desktop messages can pass.

## What it is responsible for

Keep activity and desktop operations independent of worker startup and HTTP routes.

## Main files

- [index.ts](index.ts) lists the public operations.
- [Lifecycle](lifecycle/README.md) checks whether a computer is idle.
- [Viewing](viewing/README.md) checks desktop traffic and captures pictures.

## How it connects

[Server](../../../apps/server/README.md) opens the desktop connection.
[Ops](../../../apps/ops/README.md) supplies the stream of computer and chat events.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/computers
```
