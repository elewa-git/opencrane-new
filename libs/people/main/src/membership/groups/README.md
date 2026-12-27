# Group changes

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [People and access](../../../../README.md) › [Main](../../../README.md) › [People source](../../README.md) › [Membership](../README.md) › Group changes

**Organising people into groups**

Choose the group's members → **Check the administrator's request** → Save the group change

Teams change as colleagues arrive or move to other work. Here, a group administrator's
request to create a group or change its members is checked before it is saved.

## What it is responsible for

Reuse an earlier result only for the same request and actor. Recheck access before saving.

## Main files

- [groups.ts](groups.ts) validates requests and checks the saved group history.
- [options.ts](options.ts) lists the services used to check participation in chats
  and access to their saved messages. Group commands also need the member feed.

## How it connects

The server checks the incoming request. People then checks the group history, existing
membership and the administrator's permission before saving the change.

The [group route](../../../../../../apps/server/src/members/group-routes.ts)
checks the body and path before passing a change to `@opencrane/people/groups`.
[Protocol](../../../../../protocol/people/groups/README.md) also checks the
completed command. The [People library](../../../README.md)
checks existing membership and the acting member's permission before saving it.

### Business logic

- Access is checked again just before saving.
- An earlier result is reused only when both the request and the person making it are the
  same.

## How to run or test it

Run the focused tests from the repository root.

```sh
nice -n 10 npx vitest run apps/server/test/people/groups/groups.test.ts
```
