# Turn admission tests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Assistant turn tests](../README.md) › Turn admission tests

**Asking an assistant for help**

Choose the paying account → **Check access to start** → Begin the assistant's turn

Before an assistant starts work, Server confirms who is paying, whether the account is ready
and whether access still holds. These tests also check that starting a turn needs a limited
number of reads as the chat grows. A failure could mean slow starts in long chats,
out-of-date access or raw model errors shown to readers.

## What it is responsible for

Keep slow account selection outside the short access check. Confirm that
the number of reads needed to start a turn stays bounded as chat history grows.

## Main files

- [Personal payer](personal-payer.test.ts) checks the latest default without reading
  old budget events again.
- [Admission cost](turn-admission-cost.test.ts) counts reads at several
  conversation lengths.
- [Credentials](turn-credentials.test.ts) check when the selected account
  is ready and when access must be checked.
- [Failure reports](turn-failure-report.test.ts) check that saved reasons
  survive replay and raw model errors stay private.

## How it connects

Server's chat handlers gather this evidence before a turn, and the tests compare the
resulting report with the saved events.

[Server chat handlers](../../../../src/chat/README.md) collect the access
evidence for a turn. The tests check the report and the events that the
[conversation library](../../../../../../libs/conversations/main/README.md)
reads from NATS.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/admission/`.
