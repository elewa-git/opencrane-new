# Computer desktop

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Computer access](../README.md) › Computer desktop

**Watching a Computer at work**

Choose a Computer → **Confirm its desktop** → Open view or screenshot

Someone who opens a viewer or saves a screenshot expects to see the Computer they chose.
These tests confirm the identity of the desktop before anything is shown, then check that
shutdown still works when the connection stalls. A failure could mean showing the wrong
desktop or leaving a connection open after it should have ended.

## What it is responsible for

Check the identity of a desktop before opening a viewer or saving a screenshot. Exercise
shutdown when the transport stalls.

## Main files

- [desktop-connection.test.ts](desktop-connection.test.ts)
- [executor-stop.test.ts](executor-stop.test.ts)
- [screenshot-browser.test.ts](screenshot-browser.test.ts)
- [screenshots.test.ts](screenshots.test.ts)
- [terminal-view-refusal.test.ts](terminal-view-refusal.test.ts)

## How it connects

Shared viewing fixtures supply a known desktop, permissions and client messages, so
maintainers can compare each result with a known starting point.

[Viewing fixtures](../../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/desktop
```
