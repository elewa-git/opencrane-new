# History checks

Check search parameters and safe replies before they reach the history screen.

## What it is responsible for

Recognise the evidence for a saved action and reject fields that could
expose private details. Check list pages and evidence pages separately.

## Main files

[`audit.ts`](audit.ts) defines the filters, actor kinds, public reasons,
entries and page formats. [`audit.types.ts`](audit.types.ts) describes
the checked fields for TypeScript callers.

## How it connects

[Server](../../../../../apps/server/src/audit/routes.ts) checks the query.
[Web](../../../../../apps/web/state/record/audit.store.ts) checks the reply.
Both use Zod in memory. [Events](../../../../events/fields/src/fields.ts) supplies
the request reference check for both the filter and the returned row.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-history` at the root.
