# Computer access

Check who can start a turn on a Computer, watch its desktop or take control.

## What it is responsible for

Check that repeating a turn uses its saved context and budget. When two turns race, only
one may start. Distinguish watching a desktop from taking control and end each session
when the relevant permission ends.

## Main files

- [Computer commands](sandbox.test.ts) check Pod lookups and short-lived credential delivery.
- [Turn requests](../computer-turns.test.ts) exercise admission, repeated starts and closure.
- [Computer control](control/README.md)
- [Computer desktop](desktop/README.md)
- [Viewing permissions](viewing/README.md)

## How it connects

[Viewing fixtures](../support/viewing/README.md) supply a known desktop, permissions and
client messages. [Turn handling](../../../../libs/computers/lifecycle/README.md) checks
the latest permissions and the saved Computer history before accepting a turn.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers
```
