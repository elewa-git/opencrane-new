# Page token contract

## Server use

Import `conversationListCursor` and `ConversationListChanged` from
`@opencrane/projections-pagination`. This Node module holds no state between
requests. Pass the installation's current secret and the same ordered
identity fields on every page. The caller remains responsible for checking
access and reading the current revision. Never log the secret or token.

## Issuers

The [conversation reader](../../../apps/server/src/chat/lists/conversation-list.ts)
binds the member's search, section and page size to the authorised list and
welcome revision. [Profiles](../../tools/accounts/src/profile-list.ts) bind
the service, status, page size and latest position to that member's list.
[Routine lists](../../../apps/server/src/routines/reads/routine-list.ts)
bind the view, page size and latest position to the member.
[Run history](../../../apps/server/src/routines/reads/routine-runs.ts)
binds the installation and routine ID. It checks the member separately on
each request. Profiles and both routine readers check the saved projection
generation before continuing.

## Token and position

Without a cursor both initial positions are `Number.MAX_SAFE_INTEGER`.
Call `next` with the last visible pair. Encode the list digest and both
positions as a JSON array in base64url. Sign `conversation-list:` followed
by the encoded array using HMAC-SHA256. All four issuers keep that prefix
for compatibility. A dot separates the encoded array and the base64url signature.

Check the two parts and signature before parsing the data. The expected
digest must match. The first position is a non-negative integer and the
second a positive integer. Reject a mismatched or malformed token with
`ConversationListChanged`. Never continue on the first page silently.

## Verification

The [token tests](test/README.md) check both positions, list details and refusal shape.
Use the [chat tests](../../../apps/server/test/conversations/direct/lists.test.ts),
[profile cases](../../../apps/server/test/connections/profiles/connection-profile-list.test.ts),
[routine pages](../../../apps/server/test/routines/availability/routine-list.test.ts)
and [run history](../../../apps/server/test/routines/results/routine-runs.test.ts)
with the [Server test services](../../../apps/server/test/README.md).
