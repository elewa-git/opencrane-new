# Child request index contract

## Worker and storage

Import `childRequests` from `@opencrane/projections-conversations-children`.
[Ops](../../../../apps/ops/src/projector/startup.ts) runs it in the conversations
worker. It resumes from the saved position in `child-requests-v4` and keeps
the rows in `child_requests_v4`. With no saved position, it starts at the first event.

Each row contains the silo, parent and child identifiers, request ID,
original event ID and position, first input ID and optional failure ID
and attempt number. The primary key is the silo and original event ID.
A duplicate insert leaves the first position in place. The table contains
no message text. Rebuilding it never starts a conversation or writes to the feed.

## Valid changes

The [request checks](../../../events/conversations/children/src/child-request.ts)
confirm the event source, writer, command and parent stream. A failure
marks the matching request. A retry must match its silo, parent, request
and failure and increase the failed attempt by one. A first input by
itself does not remove a request.

[Activation](../../../events/conversations/children/src/child-activation.ts)
requires the original request, creation and first input in that order.
Removal matches the silo, parent, child, request ID, intent ID and
position, and first input ID.

## Recovery and rebuilds

[Recovery](../../../conversations/main/README.robot.md#recovering-an-unfinished-request)
uses rows without a failed attempt. The index grants no permission.
Stop the conversations worker and Server readers before calling
`ProjectionRunner.rebuild(childRequests)`. Replay starts at position one
and repeats only database writes. The other conversation tables can stay in place.
