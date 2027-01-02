# Member removal fields

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about people](../../README.md) › [Member removal request](../README.md) › Member removal fields

**Removing a member from an organisation**

Finish the departure review → **Check the three request fields** → Look up any saved change

The browser and People need to agree on what a removal request contains. They share three
fields, which are the command ID, the membership position and the review revision. Checking
them first stops an incomplete request before People looks for a saved change.

## What it is responsible for

Check the command ID, membership position and revision before looking up a saved change.

## Main files

- [Request check](member-removal.ts) rejects missing or extra fields.
- [Request type](member-removal.types.ts) follows the checked fields.

## How it connects

People uses the checked fields, then handles access and recording itself.

Use the [record ID check](../../../../events/fields/src/ids.ts) with Zod.
[People](../../../../people/main/src/membership/removal.ts) owns the access check and append.

### Business logic

```mermaid
flowchart TD
  decision{"Are exactly three valid fields present?"} -->|Yes| yesPath["Continue to People's checks"]
  decision -->|No| noPath["Reject the request"]
```

- A request with a missing or extra field is rejected.
- Passing this check does not grant permission to remove anyone.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-people-removal` at the root.
