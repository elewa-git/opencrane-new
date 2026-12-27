# Add-on request list contract

## Replay

Import `addonRequests` and `readAddonRequests` from `@opencrane/projections-tools-addons`.
The [Ops catalogue worker](../../../../apps/ops/src/projector/startup.ts) runs
the list after the personal profile index and before personal tool permissions.
The [runner](../../main/src/runner.ts) tracks the list separately as `addon-requests`.

`addon.requested` creates one row in `addon_requests` keyed by silo and request ID.
It keeps the member ID, the event time and the submitted details.
A duplicate leaves the first row and its answer intact. `addon.decided` updates
the matching row in the same silo. The reply excludes `decidedBy` and the
redundant request ID. Rebuilding the list never runs either command.

## Reading the list

Pass a member ID to read only that member's requests. Omitting it reads
the organisation's queue. Both queries limit results to the selected silo.
The display name comes from [members](../../people/members/src/members.ts) in the same
silo. A missing name appears as `Former member`. The newest request comes first.
Equal times sort by request ID in ascending order.

The reader checks saved details with `addonRequestedDataSchema` and rows
with `addonRequestsSchema`. The [Server handler](../../../../apps/server/src/integrations/requests/addon-requests.ts)
loads eligible tool choices for administrators. After loading, it checks current
membership or administrator access before returning the page.
See the [HTTP contract](../../../../docs/api/addon-requests.md).
