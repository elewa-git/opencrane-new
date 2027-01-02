# File schemas and message names

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Events](../../README.md) › [File events and delivery messages](../README.md) › File schemas and message names

**Sharing a file with an assistant**

Describe the uploaded file → **Check its details and limits** → Exchange delivery messages

Server and Computer need the same understanding of a file before one sends it to the other.
These source files define the accepted file details, the size limit and each delivery
message. They also describe why a file was refused.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the upload accepted?"} -->|Yes| yesPath["Record the stored file"]
  decision -->|No| noPath["Record the refusal"]
```

- Stored uploads, refusals and delivery receipts have separate records.
- A reported workspace change needs a valid path, and a refusal needs a recognised reason.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/events-files` and the
[file tests](../test/README.md).
