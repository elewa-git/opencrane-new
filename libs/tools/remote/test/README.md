# Remote tool examples

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Remote MCP calls](../README.md) › Remote tool examples

**Using a tool in chat**

Prepare example replies → **Test the safety checks** → Developer reviews any failure

A remote tool might answer the wrong request or include private details in an error. These
examples check that safe replies stay unchanged, mismatched replies are caught and error
details stay private. They also check that an account key is refused when sending has no
finite time limit.

## What it is responsible for

Check that a safe response arrives unchanged, that a reply belongs to the
original request and that error details stay private.

## Main files

[Exchange tests](reply.test.ts) cover response checks and the revision capability.
They also refuse to open a connection for credentials without finite send limits.

## How it connects

Developers run these independent examples against the reply and revision checks, with no
live tool or gateway involved.

The tests supply independent JSON examples to the [validators](../src/README.md).
They run without a live tool or gateway.

<details>
<summary>Technical details</summary>

Exercise the checks before a credential leaves Gateway and before a reply reaches a computer.

</details>

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) to run the examples.
