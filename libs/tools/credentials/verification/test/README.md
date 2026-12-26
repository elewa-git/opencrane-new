# Personal key contract tests

Check what the private client can send and receive.

## What it is responsible for

Reject unexpected instructions and protect the fixed destination.

## Main files

[Key check tests](check.test.ts) use independent requests and malformed replies.
[Approval tests](approval.test.ts) pin the reference, digest and both nonces.
Each message has a fixed number of fields and a different purpose.

## How it connects

Exercise the [client and schemas](../src/README.md) without a live MCP or real keys.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/verification/test` at the repository root.
