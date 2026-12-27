# Add-on messages

Use the [checks](src/addon-requests.ts) from `@opencrane/protocol-tools-addons`
and the [checked types](src/addon-requests.types.ts) from
`@opencrane/protocol-tools-addons/types`.

## Submission and review

Web and Server use `addonSubmission.path` for the signed-in member’s own requests.
Administrators list requests at `addonReview.queue`. Server registers `addonReview.route`
and Web calls `addonReview.path(requestId)` to encode one request ID.
`addonSubmission.input` and `addonReview.input` use the same validators as
[the saved events](../../../events/tools/requests/src/addon-requests.ts).
Neither input accepts a caller-supplied member ID. Server binds the actor to
the signed-in session. Use the checked output, including trimmed names,
purposes and decline reasons.

## Replies

`addonRequestsSchema` returns rows with the requester name and time, a nullable
added or declined decision, and the administrator’s reviewed tool choices.
The member list has no tool choices.

`addonRequestResultSchema` accepts `appended`, `conflict`, `rejected`,
`unavailable` or `unreviewed_tool` alone. A `refused` result also requires
one of the six public `AddonRefusal` reasons. The [tests](test/addon-requests.test.ts)
reject extra fields such as the internal failure cause or event position.
See the [API](../../../../docs/api/addon-requests.md) for paths and HTTP status codes.
