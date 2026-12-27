# Assistant turn tests

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server request and recovery tests](../../README.md) › [Conversation tests](../README.md) › Assistant turn tests

**Asking an assistant for help**

Send a request → **Check and prepare the turn** → Read the reply or reason

Each request to an assistant passes access checks before Server prepares its input and
tools. These tests check that order, along with what happens when someone presses Stop, the
model fails or a Computer restarts. A failure could mean work starts without permission, or
a reader sees a live reply that disagrees with the saved history.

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

Server's chat handlers use the conversation rules to select each request and the access
checks that apply to it.

[Server chat handlers](../../../src/chat/README.md) use the
[conversation rules](../../../../../libs/conversations/main/README.md)
to select the request and the access checks that apply to it.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/`.
