# Browser identifier check

A browser tab can hold an old or damaged reference after a reload.

## What it is responsible for

Check references from the browser before they can identify a record in a request.

## Main files

[record-id.ts](record-id.ts) checks a value without reading storage or sending a request.

## How it connects

The [package guide](../README.md) shows how Web shares the stored identifier rule
with [Events](../../../../events/fields/src/ids.ts).

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-record-ids` from the root.
