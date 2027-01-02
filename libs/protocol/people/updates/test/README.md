# Member feed examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Live member updates](../README.md) › Member feed examples

**Keeping the member list up to date**

Connect or reconnect → **Test the feed messages** → Receive reliable list changes

A first connection and a resumed one ask for different things, so the member feed must tell
them apart. These tests cover both, along with role names and the public fields in replies.
A failure could mean that a reader resumes from a bad position or receives member details
nobody checked.

## What it is responsible for

Check the difference between a first connection and a resumed one.
Reject unchecked member details and malformed positions.

## Main files

[`member-updates.test.ts`](member-updates.test.ts) checks first and resumed
requests, the role names and the public fields on replies.

## How it connects

The tests run example messages through the member checks, while separate socket examples
cover them alongside other topics.

Vitest checks messages with the [member schemas](../src/realtime.ts).
[Socket examples](../../../connection/socket/test/messages.test.ts) also check these
messages alongside the other topics.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/people/updates/test` at the root.
