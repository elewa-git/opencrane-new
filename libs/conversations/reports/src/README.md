# Reading and saving a report

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Computer reports in a conversation](../README.md) › Reading and saving a report

**Validating incoming Computer reports**

Check the report → **Add trusted assistant ID** → Return fields to Server

A Computer report needs checking before Server can record it in a conversation. The code
here checks the report's fields, sets the text limit used when reply pieces are combined and
selects the fields to save. Server verifies the turn and saves the event itself.

## What it is responsible for

Check the Computer's report before Server records it as part of the conversation.

## Main files

- [computer-report.schema.ts](computer-report.schema.ts) checks the report
  and sets the text limit used when combining replies.
- [computer-report.types.ts](computer-report.types.ts) derives the checked
  type from this validator.
- [computer-report.ts](computer-report.ts) selects the fields to save.

## How it connects

[Server](../../../../apps/server/src/chat/reports/reports.ts) supplies the trusted
assistant ID. The [Events contracts](../../../events/conversations/reports/README.md)
provide the report names and the [shared checks](../../../events/fields/README.md)
validate identifiers and text.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/reports/test/`
from the repository root. See the [examples](../test/README.md).
