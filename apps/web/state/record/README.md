# History state

A person can search organisation changes, inspect supporting evidence and
check an uncertain outcome without repeating a command. Action history for
a conversation only shows what that member may see.

## What it is responsible for

- Keep the reference draft, filters and current list for one visit.
- Ignore an old search result after the member has changed the filters.
- Keep each page of evidence tied to the selected record.
- Clear both lists on a refusal. Keep the previous result after a temporary
  failure and mark it as unavailable.

## Main files

- [History store](audit.store.ts) reads lists and evidence, removes repeated
  entries and checks older results against the current selection.
- [Display choices](audit-display.ts) give the screen the same filter groups,
  decisions and outcomes that Protocol checks in each history reply.
- [States and controls](audit.types.ts) describe the available date ranges,
  the result of a read and the controls for the current conversation,
  the organisation menu and the dialog.
- [Tests](audit.store.spec.ts) exercise late replies, conversation limits
  and withdrawal of access.

## How it connects

The [history screen](../../src/app/features/record/history/README.md) opens one
store per visit. The [server](../../../server/README.md) checks access on each
read. [Protocol](../../../../libs/protocol/record/history/src/audit.ts) checks the data
returned by the server. The screen controls focus and only offers a link
supplied in an authorised reply.

## How to run or test it

From the repository root, use intercepted history replies with

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='../state/record/*.spec.ts' \
  --include='src/app/features/record/history/*.spec.ts'
```
