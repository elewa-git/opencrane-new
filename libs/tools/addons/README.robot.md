# Add-on commands

## Inputs

Import `requestAddon` and `decideAddon` from `@opencrane/tools-addons`.
The [Server routes](../../../apps/server/src/integrations/requests/addon-requests.ts)
supply the active member ID. [Input types](../../protocol/tools/addons/src/addon-requests.types.ts)
describe checked text. The [commands](src/addon-requests.ts) check submitted fields
again against the [event contracts](../../events/tools/requests/src/addon-requests.ts).
A request saves `addon.requested` at expected sequence zero on `addon-<requestId>`.

## Decisions

A decision uses the request ID followed by `-decision` as its command ID.
Check the latest request on the same subject and in the same silo.
The ten-second deadline for checking a request also applies to loading tool policy.
A decline needs a reason. For an addition, load the current policy from
`@opencrane/tools-review/choices`. Use `isToolReviewCurrent` from
`@opencrane/projections-tools-policy` and carry the reviewed sequence into the
[final check](src/addon-append.types.ts).

## Access and replay

Use `authorityFence` from `@opencrane/authz/checks/authority` to check the member
stream again at the conditional append. A request requires an active member.
A decision requires administrator access. If the accepted tool has changed,
throw before saving `addon.decided`. The request stays open.
The [route tests](../../../apps/server/test/tools/access/addon-requests.test.ts)
cover that race, unsafe fields, private lists and replay from saved events.
