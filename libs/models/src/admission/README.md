# Model admission

Before a computer can make a model call, check its turn token and read the
saved facts that identify the conversation and payer.

## What it is responsible for

Keep the original deadline while checking event positions. If a conversation
needs a longer read, refuse the attempt while one background read catches up.

## Main files

- [Personal ChatGPT plans](chatgpt/README.md) check the account, offer and provider reply.
- [decision-conversation.ts](decision-conversation.ts) checks indexed positions against the log.
- [decision-conversation-catchup.ts](decision-conversation-catchup.ts) shares a pending read.
- [decision-summary.ts](decision-summary.ts) retains payer facts without keeping message text.
- [decision-turn-token.ts](decision-turn-token.ts) checks turn claims and permitted routes.

## How it connects

The [private listener](../decision.ts) receives requests from the gateway.
[Projections](../../../projections/README.md) supplies event positions.
[Event Store](../../../event-store/README.md) supplies the saved evidence.

## How to run or test it

Run `nice -n 10 npx vitest run libs/models/test/decision-conversation-catchup.test.ts`
from the repository root.
