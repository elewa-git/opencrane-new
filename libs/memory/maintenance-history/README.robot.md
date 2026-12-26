# Settings and receipt reads

## Routes

Import `maintenanceStatus` and `maintenanceDetail` from
`@opencrane/memory-maintenance-history`. Server supplies a checked scope
and authorises the requester before returning a response to either
`GET /api/memory/:scopeId/maintenance` or
`GET /api/memory/:scopeId/maintenance/:runId`.

Pass `MaintenancePage` from `@opencrane/memory-maintenance-history/types`
to reuse the route's deadline on each page. A reader can omit the cursor
on the first page.

## Page and detail checks

The history reader checks the scope position and projection generation
before and after reading. Its page reference is bound to the silo, scope
and requester. Return at most 20 runs and 16,384 bytes per page. Use
the time of the last saved choice and current time to determine the
next eligible 02:00 UTC boundary. A prepared allowance is in euro cents.
Leave the charge unavailable until spending evidence exists.

Return only the saved receipt that matches the supplied public reference.
The [Server tests](../../../apps/server/test/memory/maintenance/README.md)
exercise paging, lost access and a rebuilt projection.
