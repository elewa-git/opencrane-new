# Personal key contract tests

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [Personal key verification](../README.md) › Personal key contract tests

**Replacing a personal key**

Member submits a replacement key → **Test the private key check** → Save the accepted key

Before a member's replacement key is saved, a private client asks for it to be checked.
These tests give that client unexpected instructions and malformed replies to see whether it
refuses them. A failure would mean that a key could go to the wrong destination, or that a
bad reply could be trusted.

## What it is responsible for

Reject unexpected instructions and protect the fixed destination.

## Main files

[Key check tests](check.test.ts) use independent requests and malformed replies.

## How it connects

Developers run these examples when changing the client or its message checks, using
independent requests with no live tool service or real keys.

Exercise the [client and schemas](../src/README.md) without a live MCP or real keys.

## How to run or test it

Run `nice -n 10 npx vitest run libs/tools/credentials/verification/test` at the repository root.
