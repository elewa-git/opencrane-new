# Desktop viewing examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Desktop viewing messages](../README.md) › Desktop viewing examples

**Watching an assistant's desktop**

Prepare example notices → **Test the time limits** → Find notices wrongly accepted

A person's view of a desktop must end when their permission does. These examples try the
shortest and longest allowed periods, missing tickets, invalid times and unexpected fields.
A failure could mean that an expired notice extends someone's access, or that an internal
waiting state appears in a message to the browser.

## What it is responsible for

Check the shortest and longest periods Web may accept. Refuse missing
tickets, invalid times and unexpected fields in notices.

## Main files

[Viewing tests](live-view.test.ts) supply admission replies, pauses and
permission notices using independent times. Internal states such as
waiting for the first access check must never appear on the socket.

## How it connects

Developers run the examples in memory against the message checks, with no live computer or
viewing connection.

The tests exercise the [message checks](../src/live-view.ts) in memory.
They use no live computer or viewing socket.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/computers/viewing/test` at the root.
