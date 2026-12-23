# Effective access

A person's membership or place in a chat can change before a command completes.

## What it is responsible for

Refuse writes when membership changes and keep the original access deadline.
Find who joined when a chat began so callers can apply later changes.

## Main files

- [member-authority.ts](member-authority.ts) checks roles, permissions and saved changes.
- [initial-joins.ts](initial-joins.ts) gives each original participant the creation event as their join.

## How it connects

[Conversations](../../../../conversations/main/src/participation/README.md)
needs the first joins to work out what history a person can see.
[Models](../../../../models/main/src/descendant-admission.ts) needs the same
joins to check access when an assistant delegates work in a shared chat.
People supplies that fact to both. This keeps Models independent of the chat
commands in Conversations, which already calls Models to check spending.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/ownership-access.test.ts
```
