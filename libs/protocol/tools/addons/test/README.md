# Add-on message examples

Check what a member or administrator can submit and read.

## What it is responsible for

Keep the two addresses distinct, carry the trimmed fields through a reply
and reject private details in a command result.

## Main files

[Request examples](addon-requests.test.ts) check the encoded path, submitted
values, returned fields, public outcomes and six refusal reasons.

## How it connects

These tests run the [message checks](../src/addon-requests.ts) in memory.
[Server tests](../../../../../apps/server/test/tools/access/addon-requests.test.ts)
exercise permissions, recorded decisions and rebuilding the list after replay.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/tools/addons/test`
from the repository root. These cases need no services.
