# Turn admission tests

Check the work Server must finish before starting an assistant turn and
what gets saved if the model refuses a request.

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

[Server chat handlers](../../../../src/chat/README.md) collect the access
evidence for a turn. The tests check the report and the events that the
[conversation library](../../../../../../libs/conversations/main/README.md)
reads from NATS.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/admission/`.
