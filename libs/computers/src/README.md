# Desktop views

These operations decide which desktop messages can pass.

## What it is responsible for

Keep desktop operations independent of HTTP routes.

## Main files

- [index.ts](index.ts) lists the public operations.
- [Viewing](viewing/README.md) checks desktop traffic and captures pictures.

## How it connects

[Server](../../../apps/server/README.md) opens the desktop connection.

## How to run or test it

Run from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/computers
```
