# Tool approvals and dispatch records

`GET /api/conversations/:conversationId/approvals` returns `cards` and a
conversation-bound `csrf` token. It requires chat access and keeps cards within
the person's latest period of participation.

Cards name absent reviewed arguments in `missingFields`. An incomplete review
has `canApprove: false` and `canDeny: true` for its requester. Its target may be
empty; other review text remains required. `canDecide` stays false for older clients.

Cards carry `requestedAt`, `decidedAt`, `usedAt` and `endedAt` when the corresponding
saved event exists. Each value is the saved event's time, converted to UTC. `decidedAt`
and `usedAt` retain the first decision and use through retries. `uses` lists each
consumed permit and its own `usedAt`, in event order. Use means `outcome_unknown`;
it never proves that a tool succeeded. `endedAt` dates denial, expiry or cancellation.
Expiry keeps its original `expiresAt` as well as the time expiry was recorded.

Cards also carry `toolReplied`. It is true only when the last consumed permit has
`adapter_response_received` evidence with the same approval and request id.
The drawer then says “Done: the tool replied”. Transport-only, uncertain and missing
evidence keep “Result not confirmed”. This describes a reply, not confirmed business
success. The saved state stays `outcome_unknown`; the existing retry rules are unchanged.
Older replies without this optional field keep the unconfirmed wording.

`cancelReason` is an optional fixed code copied from `approval.cancelled`.
Old cancellations have no reason. New cancellations distinguish stopped or ended
turns, a new message or turn, conversation closure, unpublication, changed connection,
policy, schema or profile, a revoked direct requester or assistant tool grant, and takeover.
A missing turn or elapsed catalogue check without a saved cause has no reason.
Removing a grant and later restoring it does not revive the old approval.
These reasons contain no review values, arguments, tool results or credentials.

`takeover` means a verified saved control request covers this approval's assistant,
computer generation and exact turn. Reading or polling cancels requested and approved,
unused consent with one conditional append. Generation comes from computer identity
records preceding the approval request. The cancellation's saved time supplies `endedAt`.
A lost reply or restart returns that same result. Failed persistence sends no settlement.
Used approvals keep their outcome and dispatch evidence; takeover disables their retry.
Saved denial, expiry and cancellation remain final. No scheduler scans offline waits.

`POST` to the same route accepts `{ approvalId, decision }`, with decisions
`approved`, `rejected` and `retry`. Only the requester can act. Origin, CSRF and
any required recent sign-in checks still apply. Missing fields block approval
and permit consumption, while requester denial remains available.

Requested cards carry `personalChoice` only for their requester. It contains
`serverId`, the current personal choice's `sequence`, and `canAllowAlways`.
The last field is true only when the admin allows the tool and a personal Ask
requires this prompt. Admin Ask never offers Allow always. Admin Block refuses
the call before creating a prompt.

Allow once and Deny send the ordinary `approved` and `rejected` commands and
save no personal choice. Block and Allow always first save `block` or `allow`
through the [personal choice API](tool-permissions.md), then deny or approve
this action. Each command makes one conditional append to its own stream.
An unconfirmed choice save prevents the second command. A held action still
needs its original exact-action approval after saving Allow. Later calls use
the saved choice, within the admin rule.

`canRetry` requires recorded proof of failure before dispatch. A `retry` command
records `approval.retry_requested` and allows one replacement permit. The original
live turn must submit the unchanged call again. Access, tool policy, expiry and
the bound turn are checked again. Concurrent commands cannot both succeed.
A changed request, missing observation or uncertain outcome cannot grant a retry.

`GET /api/conversations/:conversationId/tool-requests/:logicalRequestId` returns
one original Ask call's approval reference, requester, turn, saved dates and
permit attempts. Each attempt has a use date and, when saved, a dispatch start,
outcome, evidence and observation date. The reply contains no arguments, results or
credentials. Current participants can read their own participation period;
in a shared child conversation, only the requester can read this status.

The `retry` result is `eligible`, `unknown` or `ended`. Eligibility requires a
matching saved decision and proof of non-dispatch, the original computer turn
still running, the original approval still live, and a matching bridge signal
that expires within five seconds. Missing or mismatched proof stays `unknown`.
An ended turn, lost or replaced computer, or expired approval is `ended`.
The production bridge does not yet supply this signal, so current production
reads cannot return `eligible`. This GET only reads; it does not authorise or
send a replacement call. A failed read returns `unavailable` to an authorised
reader. Removed and foreign callers receive the same refusal for saved and
missing calls, including when the history read fails.

Conversation HTTP and socket rows include `tool.dispatch_recorded`, with
`requestId`, `logicalRequestId`, `callId`, `serverId`, `toolName`, `startedAt`,
`durationMs`, `outcome`, `evidence` and an `approvalId` for Ask calls. The row's
`time` is the gateway's or models process's UTC observation time. Equal `logicalRequestId` values link
attempts; Ask calls use their saved approval id. `responded` means an HTTP reply
arrived; it does not claim success.
The pinned Linux gateway's refused TCP connection proves `not_dispatched` with
`evidence: connection_refused`. The models process also records `not_dispatched` with
`evidence: dispatch_refused` when a check refuses after a confirmed saved start and
before opening the upstream connection. This latter evidence does not enable an approval
retry. For a remote HTTPS call, `adapter_dispatch_refused` carries the exact saved
start and permit details and proves that no connection was opened. This evidence
enables one requester retry. A lost start reply remains unknown. An HTTP error,
tool error text or zero charge never proves non-dispatch.

`agent.native_consent_refused` rows record `mcpServer/elicitation/request`, naming
the native request, server and bound turn. A known offered server supplies `serverId`.
The native protocol supplies no tool call id, so none is invented. Consent text,
schemas, arguments and credentials are excluded. The computer returns an
unsupported-request error and grants no permission.
