# Member details and changes

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [People state and requests](../README.md) › Member details and changes

**Managing people and access**

Select a member → **Review what would change** → Confirm role or removal

Removing someone or changing their role can take away access they rely on. This part lets an
administrator review that person's details and what they would lose before confirming.

## What it is responsible for

Request access details only for a full member record. While one change is unresolved,
prevent another. A temporary failure leaves earlier details visible. A refusal clears
them.

## Main files

[MemberDetailStore](member-detail.store.ts) owns a visit and its pending requests. [Member
requests](members-api.ts) check the [access review](../../../../../libs/protocol/people/inventory/README.md)
before showing what the member would lose. [Member types](members.types.ts)
distinguish a restricted header from the full details. The store uses the same
[role choices](members.types.ts) for confirmation and for the resulting message.
When a member becomes an owner during a review, the store tells the page to
offer the separate [ownership controls](../ownership/README.md).

## How it connects

The member page opens these reviews and shows the outcome.

The [member page](../../../src/app/features/people/members/README.md) opens reviews.
[Search](search/README.md) lists people without requesting their private details.

### Business logic

```mermaid
flowchart TD
  decision{"Has the member become owner?"} -->|Yes| yesPath["Offer ownership controls"]
  decision -->|No| noPath["Continue the review"]
```

- Access details are requested only for a full member record.
- An unresolved change prevents another from starting.
- Temporary failures leave earlier details visible, while a refusal clears them.
- A member who becomes an owner is directed to separate ownership controls.

## How to run or test it

Run the [People tests](../README.md#how-to-run-or-test-it). [Store
tests](member-detail.store.spec.ts) cover cancellation and separate visits. [Request
tests](members-api.spec.ts) cover missed replies and conflicts.
