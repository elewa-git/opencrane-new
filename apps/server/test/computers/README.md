# Computer access

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Computer access

**Checking access to an assistant's Computer**

Ask to use a Computer → **Test turns and viewing access** → End access when permission ends

Starting work on a Computer, watching its desktop and taking control of it each have their
own checks. These tests cover repeated turns, two turns starting together and permission
ending during a session. A failure could start work twice, use the wrong budget or leave
someone connected after losing access.

## What it is responsible for

Check that repeating a turn uses its saved context and budget. When two turns race, only
one may start. Distinguish watching a desktop from taking control and end each session
when the relevant permission ends.

## Main files

- [Computer commands](sandbox.test.ts) check Pod lookups and short-lived credential delivery.
- [Turn requests](computer-turns.test.ts) exercise admission, repeated starts and closure.
- [Computer control](control/README.md)
- [Computer desktop](desktop/README.md)
- [Viewing permissions](viewing/README.md)

## How it connects

Contributors run them when changing turn handling or desktop access, using a known desktop,
permissions and client messages. Temporary desktop control remains switched off in ordinary
use.

[Viewing fixtures](../support/viewing/README.md) supply a known desktop, permissions and
client messages. [Turn handling](../../../../libs/computers/lifecycle/README.md) checks
the latest permissions and the saved Computer history before accepting a turn.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers
```
