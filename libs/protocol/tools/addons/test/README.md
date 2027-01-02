# Add-on message examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Add-on requests and decisions](../README.md) › Add-on message examples

**Requesting a new tool**

Write a sample request → **Test fields and replies** → Refuse private details

Members and administrators see different parts of the same request process. These tests
check what each can submit and read. A failure could mean that the two addresses are
confused, submitted text is changed unexpectedly or private details appear in a result.

## What it is responsible for

Keep the two addresses distinct, carry the trimmed fields through a reply
and reject private details in a command result.

## Main files

[Request examples](addon-requests.test.ts) check the encoded path, submitted
values, returned fields, public outcomes and six refusal reasons.

## How it connects

Developers run these cases in memory to check public outcomes and six refusal reasons, while
Server tests cover permissions, recorded decisions and rebuilding the list.

These tests run the [message checks](../src/addon-requests.ts) in memory.
[Server tests](../../../../../apps/server/test/tools/access/addon-requests.test.ts)
exercise permissions, recorded decisions and rebuilding the list after replay.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/addons/test`
from the repository root. These cases need no services.
