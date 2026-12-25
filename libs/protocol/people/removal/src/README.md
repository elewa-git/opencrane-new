# Member removal fields

Use the same three fields when the browser sends the request and People checks it.

## What it is responsible for

Check the command ID, membership position and revision before looking up a saved change.

## Main files

- [Request check](member-removal.ts) rejects missing or extra fields.
- [Request type](member-removal.types.ts) follows the checked fields.

## How it connects

Use the [record ID check](../../../../events/fields/src/ids.ts) with Zod.
[People](../../../../people/main/src/membership/removal.ts) owns the access check and append.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-removal` at the root.
