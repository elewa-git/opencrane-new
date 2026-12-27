# Member feed examples

These examples exercise the messages a client sends and receives while
following directory changes.

## What it is responsible for

Check the difference between a first connection and a resumed one.
Reject unchecked member details and malformed positions.

## Main files

[`member-updates.test.ts`](member-updates.test.ts) checks first and resumed
requests, the role names and the public fields on replies.

## How it connects

Vitest checks messages with the [member schemas](../src/realtime.ts).
[Socket examples](../../../connection/socket/test/messages.test.ts) also check these
messages alongside the other topics.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/updates/test` at the root.
