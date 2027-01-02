# Private request tests

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Models and spending](../../README.md) › [Private decision requests](../README.md) › Private request tests

**Checking a private service request**

Send raw pieces of a command → **Read or reject the command** → Compare the result

A private command can arrive in pieces, contain damaged text or lose its sender halfway
through. These tests recreate those cases in memory, including a character split across two
pieces and a command at the exact size limit. A failure could mean that an unsafe command
reaches a route, a valid one is refused or a disconnected caller goes unnoticed before money
is held.

## What it is responsible for

Check that an incomplete, ambiguous or oversized command fails before a route
can use it. Check both ways a caller can disconnect before a hold.

## Main files

[The request tests](decision-request-body.test.ts) send raw bytes in chunks.
They include a split UTF-8 character and the exact byte limit. Check that
a leading mark fails on the forwarding path while existing readers still
return the decoded text. Reject invalid encoding and trailing data.

[Signed value tests](signed-value.test.ts) check that objects and arrays keep
their identity, parsed scalars retain their value and invalid scalars fail.

## How it connects

Developers run this suite when they change the request reader, with no permission decision
or payment taking place.

[The request reader](../src/README.md) reads a Node message assembled in
memory. No permission decision or payment takes place in this suite.

<details>
<summary>Technical details</summary>

Exercise the request reader without opening a network port.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/decision-request/test` from the
repository root with the workspace dependencies installed.
