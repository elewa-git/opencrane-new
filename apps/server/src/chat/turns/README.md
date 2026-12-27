# Turn delivery

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Chat](../README.md) › Turn delivery

**Getting a reply from an assistant**

Member sends a message → **Match it to a computer** → Assistant starts work

A saved message still has to reach the computer running the right assistant. This part finds
waiting messages, checks that each may run and sends them on for the assistant to answer.

## What it is responsible for

Check whether a turn can run, whether it already started and whether
the member has asked to stop. Recheck access after preparing tools and
before sending the turn.

## Main files

[Polling](bridge-poll.ts) shares one Computer history read across the
assistant’s sessions. A waiting Stop check holds back only that chat.
The watcher checks control requests on a separate timer. It uses existing
connections for Memory and routine work.
[Conversation delivery](bridge-conversation.ts) checks saved messages and
Computer reports before sending another turn.
[Delivery types](bridge-conversation.types.ts) describe the live connection,
the services it can use and the state retained for the next poll.
[Admission](bridge-turn-admission.ts) checks a Computer’s request to start work.
[The attempt](bridge-turn-admission.types.ts) keeps the report with the stage and replay flag.

## How it connects

The chat connection supplies the link to the computer, and this part decides when the next
turn can use it.

The [chat bridge](../bridge.ts) provides a socket for the Computer.
[Conversations](../../../../../libs/conversations/main/README.md) builds each
message. The [budget checks](../budgets/README.md) identify spending stops
that still need delivery.

### Business logic

```mermaid
flowchart TD
  decision{"Is the turn still allowed to run?"} -->|Yes| yesPath["Send it to the computer"]
  decision -->|No| noPath["Hold it back"]
```

- Access is checked again after tools are prepared and before the turn is sent.
- A turn that has already started or been stopped is recognised before delivery.
- A waiting stop check holds back only its own chat.

## How to run or test it

With the [Server test services](../../../test/README.md) available, run

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/computers/control/bridge
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/budgets/stops/bridge-budget-stop.test.ts
```
