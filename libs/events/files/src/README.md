# File schemas and message names

Check uploads and receipts before writing or replaying a file event.

## What it is responsible for

Define accepted file metadata, the publication limit and each transfer message.

## Main files

- [Event names](file-event-type.ts) identify records, scan results and inspection refusals.
- [File events](file-events.ts) define the upload size limit and describe
  stored uploads, refusals and delivery receipts.
- [Delivery](file-delivery.ts) names the messages exchanged with a Computer.
- [Changes](file-changes.ts) checks the reported workspace path and refusal reason.

## How it connects

The [registry](../../main/src/registry.ts) collects the saved event definitions.
The [Computer image](../../../../apps/computer/Dockerfile) copies the delivery
module on its own. This package performs no storage or socket operations.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-files` and the
[file tests](../test/README.md).
