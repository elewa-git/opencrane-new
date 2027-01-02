# History checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Change history](../README.md) › History checks

**Reviewing what happened in an organisation**

Enter a history search → **Check the filters and reply** → Read the history screen

The history screen should show evidence for a saved action without exposing private details.
These checks define the filters a member can use and the public fields that each reply may
contain. List pages and evidence pages are checked separately.

## What it is responsible for

Recognise the evidence for a saved action and reject fields that could
expose private details. Check list pages and evidence pages separately.

## Main files

[`audit.ts`](audit.ts) defines the filters, actor kinds, public reasons,
entries and page formats. [`audit.types.ts`](audit.types.ts) describes
the checked fields for TypeScript callers.

## How it connects

Server uses these rules on the search, and the website uses them on the reply.

[Server](../../../../../apps/server/src/audit/routes.ts) checks the query.
[Web](../../../../../apps/web/state/record/audit.store.ts) checks the reply.
Both use Zod in memory. [Events](../../../../events/fields/src/fields.ts) supplies
the request reference check for both the filter and the returned row.

### Business logic

- A reply with fields that could expose private details is rejected.
- The same request reference rule applies to the filter and to each returned entry.

<details>
<summary>Technical details</summary>

Check search parameters and safe replies before they reach the history screen.

</details>

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-history` at the root.
