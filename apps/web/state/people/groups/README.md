# Group membership

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Group membership

**Managing group access**

Open a group → **Review a membership change** → See the updated members

Adding or removing someone can change what they may use through a group. This part shows the
group and lets an administrator review its local membership before making a change. It then
follows the request until the member list catches up.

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

The group screen supplies the chosen group and displays the progress of its change.

The [group screen](../../../src/app/features/people/groups/README.md) supplies a group ID.
The panel uses [member search](../members/search/README.md). [Group
requests](requests/README.md) check the outcome.

### Business logic

- Only one change can be in progress at a time.
- Closing the search cancels queued searches and leaves the current change running.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](group-detail.store.spec.ts) check cancellation and loss of access during review.
