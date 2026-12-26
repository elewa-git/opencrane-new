# Reading a welcome and checking changes

[Welcome messages](../README.md) connect the browser to the command checks
used by Personal onboarding.

## What it is responsible for

Recognise the current script and question. Distinguish an answer from an
archive choice, which changes how the chat appears in the conversation list.

## Main files

- [refusal.types.ts](refusal.types.ts) identifies the refusal that sends a member back to welcome.
- [choices.types.ts](choices.types.ts) names the script variants and the operations on receipts.
- [welcome.ts](welcome.ts) checks saved replies, approval, receipts and archive choices.
- [welcome-commands.ts](welcome-commands.ts) checks starts and answers. Replies use the same script, variant and question checks.
- [commands.types.ts](commands.types.ts) describes the saved reply and the commands Web can submit.

## How it connects

The checks use [step numbers](../../onboarding/src/progress.ts) and
[conversation IDs](../../../../events/conversations/main/src/ids.ts).
The handler checks that the saved revision and member still have access.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/welcome/test`
from the repository root. The [examples](../test/README.md) use the public modules.
