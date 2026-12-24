# Group changes

Group administrators can create a group and change its members.

## What it is responsible for

Reuse an earlier result only for the same request and actor. Recheck access before saving.

## Main files

- [groups.ts](groups.ts) validates requests and checks the saved group history.
- [options.ts](options.ts) lists the services used to check participation in chats
  and access to their saved messages. Group commands also need the member feed.

## How it connects

The [People library](../../../README.md) exposes these operations to callers.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/groups.test.ts
```
