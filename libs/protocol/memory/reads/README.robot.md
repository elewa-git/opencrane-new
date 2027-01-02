# Memory read contracts

Import validators from `@opencrane/protocol-memory-reads`. Import the
[inferred types](src/reads.types.ts) from `@opencrane/protocol-memory-reads/types`.
Use `@opencrane/protocol-memory-reads/values` for the names that Web compares.
The [definitions](src/read-values.ts) supply `MemoryScopeKind`, `MemoryFactKind`,
`MemoryReadStatus` and `MemoryReadReason`. Tests keep their own examples so
that a changed value fails even if every caller imports it.

## Scopes, pages and details

[Read checks](src/reads.ts) require a non-empty scope id and a count
matching the returned rows. A row with reason `page_limit` retains only its
id and revision. A detail with status `unavailable` must carry a reason and
cannot return text. Web removes a `forgotten` row and clears the text
of a `quarantined` or `destroyed` revision. Other reasons can describe
a temporary failure and must not remove the last readable row. Keep a source reference only for `available`. Refused
and unavailable sources retain their status alone. Only an HTTP 503 with
`status: unavailable` and `reason: permissions_applying` tells Web to wait
for access to take effect. Server sends `MemoryReadReason.MemoryUnavailable`
(`memory_unavailable`) for an outage. Never retry it as a permission delay.
[Tests](test/memory-reads.test.ts) cover malformed
scopes, pages, missing references, removal notices and the retry condition.

## Request identity

[The reader](../../../../apps/web/state/memory/requests/memory-panel-reads.ts) compares
the checked scope and fact ids with the request. A valid reply to an earlier
request must never replace the active visit. The validators do not check
the current user or obtain access on the caller's behalf.
