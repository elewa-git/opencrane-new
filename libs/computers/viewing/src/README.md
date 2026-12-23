# Desktop viewing

The server can show a desktop or ask for one picture.

## What it is responsible for

Check the desktop messages and return only complete pictures for screenshots.

## Main files

- [options.ts](options.ts) separates the access deadline from the member lookup
  and the function that opens the desktop stream.
- [capture.ts](capture.ts) reads a single frame and returns a PNG.
- [rfb.ts](rfb.ts) checks messages in both directions and keeps viewers read-only.
- [Control](control/README.md) checks which session, if any, can send input.

## How it connects

[Server](../../../../apps/server/src/computers/README.md) checks chat access
and opens the desktop connection before passing data to this code.

## How to run or test it

Run from the repository root with the [test services](../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/screenshots.test.ts
```
