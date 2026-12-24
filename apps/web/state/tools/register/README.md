# Integration register and requests

Let administrators find a saved connection and review requests for apps that are missing.

## What it is responsible for

Keep the last successful list visible with its read time after a failed refresh. Keep the
member’s own requests separate from the administrator’s queue.

## Main files

The [register store](integration-register.store.ts) applies the
[filters](integration-filters.ts) selected by the [tabs](integration-register.types.ts).
The [featured apps](featured-apps.ts) supply local
shortcuts. The [request store](requests/addon-requests.store.ts) checks submissions and decisions.

## How it connects

The [register API](../register-api.ts) checks the rows and their read time.
The
[register](../../../src/app/features/tools/integrations/integration-register.component.ts)
shows the list. The [request
panel](../../../src/app/features/tools/elements/requests/README.md) is shared with My tools.

## How to run or test it

Run the [register tests](register.store.spec.ts) for a failed refresh, a late
read and loss of access. The [draft tests](requests/addon-requests.store.spec.ts)
check that a suggestion cannot overwrite a request in progress.
