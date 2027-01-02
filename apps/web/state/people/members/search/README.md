# Member search

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website state](../../../README.md) › [People state and requests](../../README.md) › [Member details and changes](../README.md) › Member search

**Managing people and access**

Enter a name → **Read matching people** → Choose a member

An administrator needs to find the right person before reviewing them or adding them to a
group. This part reads one page of people at a time and keeps each search separate.

## What it is responsible for

Keep searches separate. Ignore stale results, clear private rows when access ends and
start again from the first page if the account changes.

## Main files

[MembersStore](members.store.ts) owns one visit to the directory tab. [Search
requests](member-search-api.ts) check directory replies and [search
outcomes](member-search.types.ts) distinguish access still being applied from a failed
read.

## How it connects

The directory uses the results and invitation permission, while the group panel uses the
same search with its own typing delay.

The [directory](../../../../src/app/features/people/directory/README.md) uses the
invitation permission from this page. The [group
panel](../../groups/group-search.store.ts) controls its own typing delay.

### Business logic

```mermaid
flowchart TD
  decision{"Has the account changed?"} -->|Yes| yesPath["Restart at first page"]
  decision -->|No| noPath["Keep current search"]
```

- Stale results are ignored.
- Private rows are cleared when access ends.
- An account change restarts the search at the first page.

## How to run or test it

Run the [People tests](../../README.md#how-to-run-or-test-it). [Search
tests](member-search-api.spec.ts) check retries during account setup.
