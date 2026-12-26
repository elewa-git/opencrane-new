# Assistant turn tests

Check when an assistant may start work, the input and tools Server
provides and how a failed request is reported.

## What it is responsible for

Separate the checks before a turn starts from preparing its input.
Check that a failed turn saves a reason the reader can use.

## Main files

- [Stop and recovery](recovery-stop.test.ts) compare a live reply with its saved history
  when Stop, model failure or a Computer restart ends the reply.

- [Session reports](session-reports.test.ts) check the permanent refusal that
  stops Server retrying a report for a chat between people.

- [Admission](admission/README.md) checks access, credentials and safe failure reports.

- [Turn input and tools](tools/README.md) check attachments, consent and
  which tools the assistant can use.

## How it connects

[Server chat handlers](../../../src/chat/README.md) use the
[conversation rules](../../../../../libs/conversations/main/README.md)
to select the request and the access checks that apply to it.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/`.
