# Computer lifecycle and desktop views

These operations manage assistant computers and check desktop messages.

## What it is responsible for

Keep computer and desktop operations independent of worker startup and HTTP routes.

## Main files

- [index.ts](index.ts) lists the public operations.
- [Lifecycle](lifecycle/README.md) claims, monitors, pauses and resumes computers.
- [Viewing](viewing/README.md) checks desktop traffic and captures pictures.

## How it connects

[Server](../../../../apps/server/README.md) can wake a computer and open a desktop connection.
[Ops](../../../../apps/ops/README.md) starts the watcher and supplies the Kubernetes client.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/computers/main
```
