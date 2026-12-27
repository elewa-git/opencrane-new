# Destination settings contract

For people, read [README.md](README.md) first.

## Callers

The [settings route](../../admin/permissions/src/egress/domains.ts) and
[its test](../../../apps/server/test/tools/access/egress-domains.test.ts) use
`@opencrane/computers-destinations` directly. The settings route imports
`EgressOptions` from `@opencrane/computers-destinations/types`. Only that route and
the destination implementation use this contract.
The [dependency checks](../../../.dependency-cruiser.cjs)
restrict the operations to those callers. The [route registration](../../admin/permissions/src/models/access-routes.ts)
checks the session, organisation and silo, checks the origin of a write
and resolves the member. Replies use `cache-control: no-store`.

## Reads

[readDomains](src/allowed-websites.ts) requires matching silo and permission settings
and current admin access. It gives [Isolation](../../isolation/network/egress/src/egress-domains.ts)
ten seconds to load the most recent event on `egress-policy-<silo>`.
With no setting the result has `domains: []` and `sequence: 0`. A saved empty
list also removes the domain restriction but retains the new sequence.

## Changes

Server validates the request body after the session, silo and origin checks.
Direct callers use the same command type. `setDomains` checks the silo and
validates the command again so it also rejects invalid programmatic input.
The [API checks](../../protocol/computers/destinations/src/domains.ts) accept `commandId`,
`expectedSequence` and at most 100 public domain names. Check current admin
access before looking for the previous command. A repeated latest command
must match the member, expected sequence and every normalised name in order.

A different request with the same command id or a stale sequence raises
`ProviderConflict`, which Server returns as 409. For a new change, use the
same ten-second deadline to load policy and membership before the short
access check starts. Check current admin access again and pass the same check
to the conditional append. Save one `egress.domains_set` with the human member
as principal. A failed append also raises `ProviderConflict`.

## Approval in the Admin API tests

`setApprovedDomains` requires a Gateway check for a new command or an exact
retry. It sends the silo, authenticated member, operation, a fresh request id
and the digest of the command id, expected sequence and ordered normalised names.
No website names or browser credentials go to the Gateway.

The original two-second write window includes the Gateway wait. Abort the
request at that deadline. Check that the answer refers to the same request and
that both member and ownership positions match the ones used locally. Check
them again before confirming a retry or appending the event. A denial or a
changed position returns 403. An unavailable Gateway or an invalid answer
returns 503. Neither path retries or uses `setDomains` as a fallback.
The [fixture](../../../infra/dev-stack/test/website-permission.ts) connects the
two operations in the same process. There is no network route for this check.

## Tests

Use the [Server commands](README.md#how-to-run-or-test-it) and
[permission test setup](../../authz/main/README.robot.md#real-service-tests-and-licences).
The direct test covers missing settings, case normalisation, repeated commands,
conflicts, unknown members and clearing the list. The route test checks a
missing session and a request from a different browser origin.
