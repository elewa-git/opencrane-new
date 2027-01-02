# Reading a welcome and checking changes

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about assistants](../../README.md) › [Welcome chat messages](../README.md) › Reading a welcome and checking changes

**Completing the welcome chat**

Read the message → **Check its fields** → Accept or refuse it

Web and Personal onboarding need to agree on what a welcome request or reply means. These
files describe the messages and check their data, but they do not save answers or archive
chats.

## What it is responsible for

Recognise the current script and question. Distinguish an answer from an
archive choice, which changes how the chat appears in the conversation list.

## Main files

- [choices.types.ts](choices.types.ts) names the script variants and the operations on receipts.
- [welcome.ts](welcome.ts) checks saved replies, approval, receipts and archive choices.
- [welcome-commands.ts](welcome-commands.ts) checks starts and answers. Replies use the same script, variant and question checks.
- [commands.types.ts](commands.types.ts) describes replies, the welcome refusal and commands Web can submit.

## How it connects

The checks use [step numbers](../../progress/src/progress.ts) and
[conversation IDs](../../../../events/conversations/main/src/ids.ts).
The handler checks that the saved revision and member still have access.

### Business logic

- Starts, answers and replies use the same checks for the script, variant and question.
- An archive choice is separate from an answer because it changes how the chat appears in
  the conversation list.

<details>
<summary>Technical details</summary>

[Welcome messages](../README.md) connect the browser to the command checks
used by Personal onboarding.

</details>

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test`
from the repository root. The [examples](../test/README.md) use the public modules.
