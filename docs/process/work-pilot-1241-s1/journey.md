# Pilot update guide and test helper checks

Date: 1 December 2026. Builder's own checks only.
Base on main: `47e74f3ef`.

Journey: not applicable (docs and test helpers only; product code unchanged).

## Existing journey evidence

PASS is inherited from the latest fresh CORE run recorded in the
[update receipt on main](../work-pilot-1167-s3/journey.md#current-run).
That run took place on 28 November 2026 with product commit
`2d53dec824a0520981e14f91af01bc31f66187fd`. It passed chat, member access,
PDF upload and preview at 1280 px and 390 px. The same receipt records the
populated update, unsafe-update refusals and rollback checks before teardown.
The #1167 issue discussion confirms those results and the owner's decision to
move the guide correction and two style fixes to #1241.

NOT RUN: a new live journey for this change, under the docs-only exception.
No stack was claimed, no browser screenshots were taken and no model calls
were made. The inherited run used the stand-in model and does not prove an
update with a real provider, a production cutover or a move to another host.

## Source checks

- PASS: the unchanged image-build tests before editing, 6 tests.
- PASS: the changed image-build test file twice after editing, 6 tests per run.
  The tests still check image identity, failed-build cleanup, cancellation,
  archived validation inputs and forced termination of child processes.
- PASS: typecheck, scoped ESLint, the event catalogue (175 event types), Knip,
  changelog lint and README lint. Knip reported two configuration hints.
- PASS: Markdown lint, public privacy and secret scans.
- NOT RUN: a new failing behaviour test. This change preserves the existing
  assertions and only expands two helpers into named steps.

The process-state parsing and timeout error creation each have named steps.
The replaced expressions were removed. No helper was shared across packages,
no dependency was added and no size limit changed. Shipped-code changes: 0 lines.
