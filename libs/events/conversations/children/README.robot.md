# Child conversation contracts

## Request

Import [the request checks](src/child-request.ts) from
`@opencrane/events-conversations-children/request`.
Import [ChildRequest](src/child-request.types.ts) as a type from
`@opencrane/events-conversations-children/request.types` for checked requests.
The [event reader](../../main/src/parse.ts) uses `validChildRequest` from the same
request module. It checks the writer of a request, failure, retry or activation
after the registry has checked the payload. It leaves other records unchanged.
The initial participants come from [shared child conversations](../membership/src/children.ts).
They must be distinct, include the creator and have joined the parent before the
source message. The parent and child must differ. The allowance uses the
[budget root check](../../budgets/main/src/budget-root.ts) and is measured in euro cents.

Use `childRequested`, `childStartFailed` and `childRetryRequested` to recognise
these records. The `ChildStartStage` and `ChildStartReason` values describe the
step that failed and the reason the attempt stopped.

A request comes from Server on behalf of the human creator. A failure comes
from Server as a system principal. A retry comes from Server on behalf of a
person. All three records use the parent stream, omit a Computer report and
match the command ID to the event ID. Failures can name attempts one to three.
A retry names the preceding failure and attempt two or three.

## Activation

Import [the activation checks](src/child-activation.ts) from
`@opencrane/events-conversations-children/activation`. Server records activation
on the child stream on behalf of the requester. The `childActivated` name
identifies this record. Use `maximumStartAttempts` for the shared upper limit.
The `isChildStartCommand` check verifies the stream, source and command identity
before each writer check examines the principal. The request position precedes
creation and creation precedes the first input. The attempt is between one and three.
The saved command must still pass the caller's access checks before execution.

## Publication

Import [the publication checks](src/child-publication.ts) from
`@opencrane/events-conversations-children/publication`. Require the parent,
child, publisher, review digest and plain text utterance. A final update must include
`resultEventId`, `resultPosition` and `turnId`. An interim update can omit all
three. A partial reference is invalid for either kind. Use
`ChildPublicationKind` for the two accepted values.

## Verification

Run the [package checks](README.md#how-to-run-or-test-it). The [registry tests](../../../../tests/events/children/README.md)
cover the accepted writer, event name, subject and position ordering.
