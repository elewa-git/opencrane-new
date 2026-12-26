# Tool offers for a chat turn

## What this is

Select the reviewed tools an assistant may see on one turn.
A member who has connected a personal account can still restrict which
assistants may use it. Check that choice before including the tool in
a message to the assistant’s computer.

## Where it fits

[Server](../../../apps/server/src/chat/README.md) uses these checks when
preparing a message. [Accounts](../accounts/README.md) uses the same
checks to explain when a member needs to connect a service.
[Conversations](../../conversations/main/README.md) decides whether the
session can receive tools and keeps the same list for a repeated delivery.

```mermaid
flowchart LR
  server["Server"] -->|requester and assistant| offers["Tool offers"]
  accounts["Accounts"] -->|check missing connections| offers
  offers -->|check both grants| access["OpenFGA"]
  offers -.-> consent["Personal account consent"]
  offers -->|read saved choices and policy| log["NATS JetStream"]
  offers -->|reviewed definitions| server
  server -->|deliver turn| computer["Assistant computer"]
```

## What it is responsible for

Check grants for the member and assistant separately. Check
[personal account consent](../credentials/consent/README.md) for the selected assistant.
Compare each saved
definition with the administrator’s review and apply the member’s choices.
Keep the list within the computer’s message limit. For private Memory,
check the caller and the installation’s test results before and after
selecting tools. Each call still comes from the assistant through the
[Agent Gateway](../../../apps/agent-gateway/README.md).

## Processes it handles

A calendar service may offer several actions. A blocked action stays out
of the message. An action needing approval appears only when the caller
can wait for the answer. A personal service also needs the right account
for this member and assistant. A connection notice may recognise a
renewable account while the turn itself still requires a valid token.

## How to run or test it

Supply the signed-in member’s silo, event store and access binding.
Pass the resulting checks into the builder with the turn details.

```ts
import { turnToolReaders } from '@opencrane/tools-offers/turn-readers';
import { buildTurnTools } from '@opencrane/tools-offers/turn-tools';

const readers = turnToolReaders(options);
const input = { ...turn, ...readers };
const tools = await buildTurnTools(input);
```

Run the checks from the repository root with the local NATS test service.

```sh
nice -n 10 npm run typecheck -w libs/tools/offers
nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/conversations/turns/tools/
```

## Where to read more

See [Tools and accounts](../README.md), the [selection code](src/README.md),
the [exact limits and checks](README.robot.md) and the
[tool catalogue](../catalogue/README.md).
