# Side conversation examples

Check the public choices a member may review and the details that stay hidden.

## What it is responsible for

Keep examples of the accepted fields, limits and status names independent
of the message validators. Make sure a retry cannot change a saved request.

## Main files

[Review examples](child-review.test.ts) cover the payer, limits, stale replies
and hidden requests. [Retry examples](child-retry.test.ts) check that the
two references are sufficient and reject extra fields.

## How it connects

The examples run the [message checks](../src/child-requests.ts) in memory.
[Server tests](../../../../../apps/server/test/conversations/children/README.md)
exercise actual access decisions and recovery after a lost reply.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/children/test`
from the repository root. No services are needed.
