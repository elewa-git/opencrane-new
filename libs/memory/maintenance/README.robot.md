# Nightly Memory settings and checks

## Maintenance settings and history

Import the settings handlers from `@opencrane/memory-maintenance/binding`.
Server checks the session and read access for
`GET /api/memory/:scopeId/maintenance` and
`GET /api/memory/:scopeId/maintenance/:runId`.

For `POST /api/memory/:scopeId/maintenance/binding`, the writer reads the
scope history before starting the short access check. It checks membership
and scope rights on every change. It checks the assistant and payer only
when enabling maintenance. A successful change appends one
`memory.maintenance_bound` event. A retry with identical settings returns the
original receipt. An occupied command id or stale revision conflicts.
No call to a model starts here.

The history reader checks the scope position and projection generation
before and after reading. Its page reference is bound to the silo, scope
and requester. Show a prepared allowance in cents and leave the actual
charge unavailable until spending evidence exists. The
[preparation tests](../../../apps/server/test/memory/maintenance/memory-maintenance-preparation.test.ts)
cover a changed binding, a missing route and recovery of a saved night.

## Nightly preparation

Import `prepareNightlyMaintenance` from `@opencrane/memory-maintenance/maintenance-preparation`.
Import `MaintenanceAdmission` from `@opencrane/memory-maintenance/maintenance-root.types`.
Read the original night and its scope before checking access. Look for the
saved result first. Recover a missing receipt from the exact budget event
before requesting another allowance. If the outcome cannot be checked,
leave it unconfirmed and keep dispatch disabled. Set `dispatch` to
`maintenanceDispatch` from `@opencrane/protocol-memory-receipts/values`.
Use the response values
from [the private request](../preparation/src/request.ts) to let the
dispatcher decide when to retry.

Require the original settings, unchanged revisions and an unoccupied scope
within 15 minutes of the intended time. A personal run has a 100-cent limit.
[The models process](../../../apps/server/src/models-main.ts) supplies the
budget actor, provider secrets and deployment check. Confirm membership,
grants, computer, tool policy and provider before the actor writes the
allowance. Keep the final two-second deadline in the queue. The actor owns
the budget event. Memory saves the result on the scope stream.
The internal refusal keeps its cause for diagnosis. Expose only the
recorded reason in the receipt. Never include provider details in a reply.

## Infrastructure

Server owns the session and supplies the original scope, event store and
read database. The private process supplies the budget actor and provider
checks. Keep scheduling, worker startup and deployment settings with the apps.

## Tests

Follow the [Server tests](src/README.md#how-to-run-or-test-it).
Check a stale page, a repeated choice, a lost allowance reply and an
ineligible requester. None of these cases starts a model call.
