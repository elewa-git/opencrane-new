# Browser identifier check

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Record messages](../../README.md) › [Record identifiers](../README.md) › Browser identifier check

**Returning to a saved record**

Reload a browser tab → **Check the stored reference** → Request the matching record

A browser tab can hold an old or damaged reference after a reload. This check decides
whether the reference is well formed enough to identify a record in a request. It uses the
same rule as the saved records.

## What it is responsible for

Check references from the browser before they can identify a record in a request.

## Main files

[record-id.ts](record-id.ts) checks a value without reading storage or sending a request.

## How it connects

The website passes in a value and uses the answer before making a request.

The [package guide](../README.md) shows how Web shares the stored identifier rule
with [Events](../../../../events/fields/src/ids.ts).

### Business logic

- The check only examines the value it receives. Reading storage and sending requests remain
  the website's job.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-ids` from the root.
