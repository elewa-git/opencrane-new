# Side conversation examples

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Conversation messages](../../README.md) › [Side conversation requests](../README.md) › Side conversation examples

**Asking an assistant about a group message**

Prepare example requests → **Check reviews and retries** → Check that private details stay hidden

Members need to trust that the choices they reviewed are the ones being used. These examples
cover the payer, spending limits, stale replies, hidden requests and retries. A failure
could mean that private details are exposed or that a retry can change a saved request.

## What it is responsible for

Keep examples of the accepted fields, limits and status names independent
of the message validators. Make sure a retry cannot change a saved request.

## Main files

[Review examples](child-review.test.ts) cover the payer, limits, stale replies
and hidden requests. [Retry examples](child-retry.test.ts) check that the
two references are sufficient and reject extra fields.

## How it connects

Developers run them in memory, while separate Server tests cover real access decisions and
recovery after a lost reply.

The examples run the [message checks](../src/child-requests.ts) in memory.
[Server tests](../../../../../apps/server/test/conversations/children/README.md)
exercise actual access decisions and recovery after a lost reply.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/conversations/children/test`
from the repository root. No services are needed.
