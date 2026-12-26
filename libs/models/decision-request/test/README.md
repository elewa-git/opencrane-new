# Private request tests

Exercise the request reader without opening a network port.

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

[The request reader](../src/README.md) reads a Node message assembled in
memory. No permission decision or payment takes place in this suite.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/decision-request/test` from the
repository root with the workspace dependencies installed.
