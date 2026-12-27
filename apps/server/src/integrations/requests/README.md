# Requests for new tools

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Integrations](../README.md) › Requests for new tools

**Asking for a new tool**

Member requests an add-on → **Administrator reviews the request** → Permission is granted separately

A member may need a tool the organisation has yet to offer. They can ask for it from My
tools, and an administrator either links the request to a reviewed tool or explains why it
was declined.

## What it is responsible for

Keep each member’s list private. Check an administrator’s current access
before serving the review queue or accepting a decision. A successful
decision records an answer. Granting permission is a separate action.

## Main files

- [Routes](addon-requests.ts) check the session, origin and submitted fields
  and translate failures into safe replies.
- [Types](addon-requests.types.ts) describe the catalogue and the outcome
  returned by the command handler.

## How it connects

Server shows each member their requests, while Tools checks the current review and records
the administrator's decision.

[Protocol](../../../../../libs/protocol/tools/addons/README.md) checks the submitted fields.
[Server](../../../README.md) reads the list from the
[projection](../../../../../libs/projections/tools/addons/README.md).
[Tools](../../../../../libs/tools/addons/README.md) checks the current
review and records a request or decision in the event log.

### Business logic

- Each member's list stays private.
- Only a current administrator can see the review queue or decide.
- Linking a request to a tool records an answer and grants no permission.

## How to run or test it

Use the Server test services to check member privacy and a tool change
between review and save.

```sh
nice -n 10 npx vitest run apps/server/test/tools/access/addon-requests.test.ts
```
