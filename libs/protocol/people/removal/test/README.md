# Reviewed removal examples

Check what the member page can send after a departure review.

## What it is responsible for

Reject malformed revisions, unsafe positions and any extra target in the request body.

## Main files

[Request examples](member-removal.test.ts) also compare the exported type with a valid command.

## How it connects

Vitest exercises the [request check](../src/member-removal.ts) without starting Server.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/people/removal/test` at the root.
