# Spending choice contracts

## List a page

`loadPage` from `@opencrane/budgets-choices` expects
[BudgetPageOptions](../pages/src/budget-page.types.ts) and a checked
[choices query](../../protocol/models/budgets/README.md). Capture the
latest event position once. Require the groups checkpoint for payers,
and both groups and model access for assistants. Keep the page in
`applying` while any required checkpoint is missing or behind.

Share one ten-second deadline across the checkpoints, candidate query,
limits and resource summaries. Check the time before returning. Advance
from the last candidate examined, even if all candidates were excluded.
A stale or failed budget read leaves the limit unavailable. A timeout
ends the read. Preserve a confirmed zero as a set limit.

## Choosing a resource

[Resource summaries](src/budget-resource.ts) retain up to 64 streams and
2 MiB per resource kind. Each estimate allows 512 bytes plus twice the
serialised byte length of the saved facts. Check the group, assistant and computer as needed.
Retirement remains effective even when a later lifecycle event exists.
A [resource lookup](src/budget-resource.types.ts) shares the caller's silo,
store, deadline and observed positions. Each row on a page gets its own map.
Keep the positions for all choices in one save so no access check loses a stream.

## Saving a change

The caller verifies the signed request. `budgetScope` from
`@opencrane/budgets-choices/scope` parses the checked command and returns
the positions that must still be current. Only a saved default payer equal
to `installation-default` can skip the group check. Read budget history
before the caller starts the two-second write access check.

`respondBudgetRefusal` from `@opencrane/budgets-choices/refusal` sends a safe
response on the caller's existing HTTP
connection. A stale choice returns 422, lost permission 403, an invalid
command 400 and other failures 503. The caller retains the cause.

## Verification

The [Server suite](../../../apps/server/test/budgets/admission/budget-choices.test.ts) covers
paging, lost access, slow queries and invalid limits. The
[save tests](../../../tests/integration/models/authority/test/budget-scope.test.ts) cover changes
during the access check and recovery after a lost reply.
