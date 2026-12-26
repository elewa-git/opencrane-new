# Computer desktop

Check what the server can show from a particular Computer.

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

[Viewing fixtures](../../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/desktop
```
