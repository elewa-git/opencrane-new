# Desktop traffic tests

Check the bytes passed between the browser, Server and an assistant’s computer.

## What it is responsible for

Exercise split messages, extension notices, forbidden input and complete
or missing pixels without connecting to a live desktop.

## Main files

[traffic.test.ts](traffic.test.ts) supplies independent RFB messages and checks
the resulting requests and PNG pixels.

## How it connects

[Stream checks](../src/rfb.ts) receive recorded bytes. [Capture](../src/capture.ts)
uses a pair of local Node streams. See the [Server tests](../README.robot.md#verification)
for live access checks, storage and scanning.

## How to run or test it

Run `nice -n 10 npx vitest run libs/computers/rfb/test` from the repository root.
