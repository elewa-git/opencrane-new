# Member review replies

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member access reviews](../README.md) › Member review replies

**Reviewing a member's access**

Gather the access records → **Check the review reply** → Offer possible changes

An administrator reviewing a member needs two facts side by side, which are where the access
came from and whether it works now. These files check the access list, the departure review
and the explanation for each tool. They also protect details the viewer is not entitled to
see.

## What it is responsible for

Check the access list and departure review. Keep an explanation private
when the caller cannot see the underlying grant.

## Main files

[Member inventory](member-inventory.ts) checks access, departure and tool replies.
[Review types](member-inventory.types.ts) derive rows and tool explanations from these checks.
[Review values](review-values.ts) name the outcomes, missing tool sections and limit per row.

## How it connects

The people service supplies the records, and the website checks the reply here before
offering any change.

[People](../../../../people/main/src/membership/inventory/README.md) supplies
records for the review. [Web](../../../../../apps/web/state/people/members/README.md)
checks the reply before offering any change.

### Business logic

```mermaid
flowchart TD
  decision{"Can the caller see the grant?"} -->|Yes| yesPath["Explanation can be shown"]
  decision -->|No| noPath["Explanation stays private"]
```

- An explanation stays private when the caller cannot see the underlying grant.
- The reply names any tool sections that are missing.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-inventory` from the root.
