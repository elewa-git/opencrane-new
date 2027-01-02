# Turn input and tool tests

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Server](../../../../README.md) › [Server request and recovery tests](../../../README.md) › [Conversation tests](../../README.md) › [Assistant turn tests](../README.md) › Turn input and tool tests

**Asking an assistant for help**

Attach files or text → **Offer reviewed tools** → Approve a held action

An assistant may need a person's files or an outside account to complete a request. These
tests check which content and reviewed tools it receives, and when someone must give
permission. A failure could mean user text is treated as tool instructions, a permit is used
twice or a personal key is sent after permission expires.

## What it is responsible for

Keep user content separate from the instructions that control a tool.
Check the selected account and the assistant's consent before offering
an operation.

## Main files

- [Tool delivery](bridge-turn-tools.test.ts) checks the definitions a Computer
  receives while grants, sign-in and file access change.
- [Waiting for a decision](bridge-approvals.test.ts) checks replies to held
  calls, including retry after a lost reply and cancellation during takeover.
- [Personal key release](personal-key-dispatch.test.ts) matches a tool request to the saved
  credential release and checks that the permit cannot be used twice.
  It also checks that a slow certificate check cannot send a key after permission expires.
- [Turn input](../../../../../computer/test/turns/input/turn-input.test.ts) checks attachment paths, limits on
  extracted text and how the request labels remembered content.
- [Reading permission](turn-tool-readers.test.ts) checks account selection
  and assistant consent during the same request.
- [Offered tools](turn-tools.test.ts) check the saved review and the
  circumstances that require approval.

## How it connects

Server's chat handlers use the tool rules to assemble this input before the assistant can
call an operation.

[Server chat handlers](../../../../src/chat/README.md) assemble the input
using the [tool rules](../../../../../../libs/tools/README.md). These
tests check the proposed operations before the assistant can call one.

## How to run or test it

Use the [Server test services](../../../README.md) and run from the repository root.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools
```
