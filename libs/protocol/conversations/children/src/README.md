# Checks for a side conversation

The [message contract](../README.md) describes each stage from a first
review to a request to retry a saved failure.

## What it is responsible for

Check the input and reply fields for each operation and limit which
identifiers Web can receive when it asks for a status.

## Main files

[Child requests](child-requests.ts) requires explicit reviewed choices
and recognises stale reviews and queued, failed or unconfirmed starts.

## How it connects

Use the [initial audience limit](../../../../events/conversations/membership/src/groups.ts),
the [conversation IDs](../../../../events/conversations/main/src/ids.ts)
and the [saved request checks](../../../../events/conversations/children/src/child-request.ts).
[Server](../../../../../apps/server/src/chat/children/child-routes.ts)
verifies a signed review before acting on its contents.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-conversations-children`
from the repository root. See the [test guide](../test/README.md).
