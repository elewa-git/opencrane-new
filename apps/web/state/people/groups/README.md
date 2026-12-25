# Group membership

Show one group and review additions or removals to its local membership.

## What it is responsible for

Keep one change in progress at a time. Closing the search panel cancels queued searches
and leaves the current command with the group.

## Main files

[GroupDetailStore](group-detail.store.ts) follows a command until the list catches up.
[GroupSearchStore](group-search.store.ts) waits for typing to pause and combines search
results. The [review types](group-detail.types.ts) identify the selected member,
the draft removal and each grant made through that group. [Change messages](group-change-messages.ts)
distinguish a request that needs a status check from one the server refused.

## How it connects

The [group screen](../../../src/app/features/people/groups/README.md) supplies a group ID.
The panel uses [member search](../members/search/README.md). [Group
requests](requests/README.md) check the outcome.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](group-detail.store.spec.ts) check cancellation and loss of access during review.
