# Computer access

Exercise the requests that connect a browser to a running Computer.

## What it is responsible for

Distinguish watching a desktop from taking control. Check when each permission ends and when
the server must disconnect the client.

## Main files

- [Computer commands](sandbox.test.ts) check Pod lookups and short-lived credential delivery.
- [Computer control](control/README.md)
- [Computer desktop](desktop/README.md)
- [Viewing permissions](viewing/README.md)

## How it connects

[Viewing fixtures](../support/viewing/README.md) supply a known desktop, permissions and
client messages.

## How to run or test it

Use the [Server test services](../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers
```
