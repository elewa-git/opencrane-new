# Member search

Read a page of people for the directory or the group search panel.

## What it is responsible for

Keep searches separate. Ignore stale results, clear private rows when access ends and
start again from the first page if the account changes.

## Main files

[MembersStore](members.store.ts) owns one visit to the directory tab. [Search
requests](member-search-api.ts) check directory replies and [search
outcomes](member-search.types.ts) distinguish access still being applied from a failed
read.

## How it connects

The [directory](../../../../src/app/features/people/directory/README.md) uses the
invitation permission from this page. The [group
panel](../../groups/group-search.store.ts) controls its own typing delay.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Search
tests](member-search-api.spec.ts) check retries during account setup.
