# Member review replies

Keep the recorded source of access beside the latest permission results.

## What it is responsible for

Check the access list and departure review. Keep an explanation private
when the caller cannot see the underlying grant.

## Main files

[Member inventory](member-inventory.ts) checks access, departure and tool replies.
[Review types](member-inventory.types.ts) derive rows and tool explanations from these checks.
[Review values](review-values.ts) name the outcomes, missing tool sections and limit per row.

## How it connects

[People](../../../../people/main/src/membership/inventory/README.md) supplies
records for the review. [Web](../../../../../apps/web/state/people/members/README.md)
checks the reply before offering any change.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-inventory` from the root.
