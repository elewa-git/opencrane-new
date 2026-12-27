# Requests for new tools

A member can ask for an add-on from My tools. An administrator can link
the request to a reviewed tool or explain why they declined it.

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

[Protocol](../../../../../libs/protocol/tools/addons/README.md) checks the submitted fields.
[Server](../../../README.md) reads the list from the
[projection](../../../../../libs/projections/main/src/addon-requests.ts).
[Tools](../../../../../libs/tools/addons/README.md) checks the current
review and records a request or decision in the event log.

## How to run or test it

Use the Server test services to check member privacy and a tool change
between review and save.

```sh
nice -n 10 npx vitest run apps/server/test/tools/access/addon-requests.test.ts
```
