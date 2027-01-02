# Side conversation messages

Import the [checks](src/child-requests.ts) from
`@opencrane/protocol-conversations-children`. The
[HTTP API](../../../../docs/api/group-chats.md#reviewed-child-requests)
describes the session, access decisions and saved steps.

## Review and start

`childReviewInputSchema` requires a request ID, source message ID,
assistant ID and 1–97 participant IDs. The allowance defaults to 1,000
euro cents. `childReviewResponseSchema` requires the reviewed amount, the
paying group, a non-empty signed review and the expiry in Unix milliseconds.

`childStartInputSchema` checks the request ID, source message ID and review.
The review text can contain up to 128,000 characters. Server verifies the
signature, expiry and current access. A successful parse alone grants no rights.

On a 409, `staleChildReviewSchema` recognises `staleChildReview` (`review_stale`).
A member must review changed access or choices again. Other conflicts can have a different cause.

## Status and retry

`childRequestStatusSchema` rejects extra fields. `ChildRequestState.Unconfirmed`
sends only `{ "state": "unknown" }` if the requester cannot see a matching
request. This gives no assurance that a lost request failed. Only queued
or failed replies identify the request. A queued reply can include the
side conversation ID. A failed reply identifies a saved failure, stage,
reason and attempt.

`childRetryInputSchema` accepts only `retryId` and `failureEventId`.
[Retry tests](test/child-retry.test.ts) reject attempts to replace the
audience, cost, text or source.

## Chat origin

Import `chatOriginSchema` from `@opencrane/protocol-conversations-children/origin`
([src/origin.ts](src/origin.ts)). The schema uses `@opencrane/events-conversations/ids`
and includes the original message only when the requester can see the parent.
