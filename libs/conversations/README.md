# Conversations

## What this is

Read saved conversations and choose which messages an assistant can use.
When someone sends a message, the assistant needs the right earlier exchanges.
A shared computer can run several sessions, each with its own history.

## Where it fits

The [server](../../apps/server/README.md) handles requests and talks to the
assistant's computer. It asks this library for facts about saved conversations.

```mermaid
flowchart LR
  server["apps/server<br/>chat requests"] -.-> chat["libs/conversations<br/>history and turns"]
  chat -.-> store["libs/event-store<br/>saved messages and reports"]
  chat -.-> views["libs/projections<br/>older joins and closes"]
  chat -.-> events["libs/events<br/>command and message records"]
  chat -.-> models["libs/models<br/>Memory checks"]
  chat -.-> auth["libs/auth<br/>saved computer activity"]
```

## What it is responsible for

- Create conversations, save messages and check repeated requests.
- Find current participants and check which earlier messages they may read.
- Check whether someone still has access through the parent of a side conversation.
- Choose earlier exchanges for private and shared sessions.
- Keep positions of saved messages and reports so retries can check the original result.
- Check whether a side conversation is ready to start.
- Give a Stop request priority over reports still waiting to be saved.
- Record a spending refusal and recover it after a computer restarts.

## Processes it handles

1. **Someone opens a list.** Check that the next page still belongs to the same list.
2. **An assistant starts a reply.** Select earlier exchanges that fit. Keep replies
   from turns that used Memory out of the private history passed to a later turn.
3. **A computer reconnects.** Check saved turn endings and restore any missing
   spending refusal without charging for the refused work.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run typecheck -w libs/conversations
nice -n 10 npx vitest run apps/server/test/private-context.test.ts
```

## Where to read more

- [Source guide](src/README.md) lists the public operations.
- [Conversation contracts](README.robot.md) explain limits and failure cases.
- [Server chat](../../apps/server/src/chat/README.md) explains requests and live updates.
