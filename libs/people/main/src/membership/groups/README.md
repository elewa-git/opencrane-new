# Group changes

Group administrators can create a group and change its members.

## What it is responsible for

Reuse an earlier result only for the same request and actor. Recheck access before saving.

## Main files

- [groups.ts](groups.ts) validates requests and checks the saved group history.
- [options.ts](options.ts) lists the services used to check participation in chats
  and access to their saved messages. Group commands also need the member feed.

## How it connects

The [group route](../../../../../../apps/server/src/members/group-routes.ts)
checks the body and path before passing a change to `@opencrane/people/groups`.
[Protocol](../../../../../protocol/people/groups/README.md) also checks the
completed command. The [People library](../../../README.md)
checks existing membership and the acting member's permission before saving it.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/people/groups/groups.test.ts
```
