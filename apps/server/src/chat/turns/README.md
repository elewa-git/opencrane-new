# Turn delivery

Match a waiting message to the Computer running the right assistant.

## What it is responsible for

Check whether a turn can run, whether it already started and whether
the member has asked to stop. Recheck access after preparing tools and
before sending the turn.

## Main files

[Polling](bridge-poll.ts) finds sessions with work to do.
[Conversation delivery](bridge-conversation.ts) checks saved messages and
Computer reports before sending another turn.
[Delivery types](bridge-conversation.types.ts) describe the live connection,
the services it can use and the state retained for the next poll.
[Admission](bridge-turn-admission.ts) checks a Computer’s request to start work.
[The attempt](bridge-turn-admission.types.ts) keeps the report with the stage and replay flag.

## How it connects

The [chat bridge](../bridge.ts) provides a socket for the Computer.
[Conversations](../../../../../libs/conversations/main/README.md) builds each
message. The [budget checks](../budgets/README.md) identify spending stops
that still need delivery.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts
```
