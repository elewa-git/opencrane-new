# Side conversations

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Conversations](../../../../README.md) › [Main](../../../README.md) › [Conversation source](../../README.md) › [Conversation turns](../README.md) › Side conversations

**Asking an assistant to work separately**

Member picks a message → **Prepare the side conversation** → Release its first input

Someone may want an assistant to pick up one message without filling the original chat.
Conversations prepares a separate chat for that work. Its first input cannot go to the
assistant unless the saved request, new chat and input all match.

## What it is responsible for

Keep the first input waiting until a saved activation matches the parent request,
the new conversation and that input. Even an activated conversation must wait if
Server has no address for the service that checks a new start.

## Main files

[Origin](origin.ts) checks access to both conversations before showing a link
to the exact message that started the side chat.

[Protocol](../../../../../protocol/conversations/children/README.md) checks incoming fields.
[The request handler](child-requests.ts) checks that the requester wrote the message,
that the selected people could see it and that the paying group matches the assistant.
[Request types](child-requests.types.ts) connect each step to the event data it saves.
The saved request fixes those choices. [Activation](child-activation.ts) checks them
against the new chat and its first message. [The attempt history](child-failure.ts)
keeps a late failure from blocking a later attempt.

[Preparation](child-root.ts) checks which model the assistant may use and
whether its computer is still ready.
[Models](../../../../../models/main/src/budgets/root-budget.ts) checks
the spending limit and records the allowance for this run. Setting this limit
does not reserve or spend money.

[Turn admission](child-turn.ts) checks the requester, computer and thread before
accepting the payer. [The start details](child-turn.types.ts) also carry the deadline
for rechecking access. [Server](../../../../../../apps/server/src/chat/children/child-routes.ts)
uses the [request checks](child-requests.ts) when someone starts or retries a chat.

[Publication](publications.ts) checks who can see a reviewed answer and
whether the original chat is still open. Only the
[publication routes](../../../../../../apps/server/src/chat/commands/publications.ts)
can call it. After loading both conversations, the route checks the command
against the [review and publication rules](publication.validators.ts).
The Server tests also use these rules to read the signed review fields
before checking whether a change invalidates the review.
The [checked attempt](publication.types.ts) keeps the log position and deadline
with that command. A retry checks the saved answer before trying another write.

[child-hold.ts](child-hold.ts) reads the saved request and activation through
Event Store. Delivery and the first turn both wait for activation and a configured
[command listener](../../../../../../apps/agent-gateway/src/commands/README.md).
[Child access](../child-access.ts) separately checks whether the
reader still has access through the parent conversation.

## How it connects

The [chat routes](../../../../../../apps/server/src/chat/children/child-routes.ts) let a person
review and confirm who will see the message. After an interruption,
[Server](../../../../../../apps/server/src/chat/children/child-recovery.ts) schedules
another check. [Recovery](recover-child-requests.ts) finds unfinished requests
in PostgreSQL. It checks the original event and current access before finishing
the same conversation. It leaves the request queued if a check is unavailable.

[Computers](../../../../../computers/lifecycle/src/child-start.ts) checks the
computer and thread for a new turn. [Routine preparation](../../../../../../apps/server/src/routines/preparation/routine-root.ts)
uses the same model and computer checks.

[Server](../../../../../../apps/server/src/chat/turns/bridge-conversation.ts) checks whether
to release the first input to the assistant's computer. When the computer reports
a start, [Server checks again](../../../../../../apps/server/src/chat/turns/bridge-turn-admission.ts)
before asking for permission to spend. A mismatched activation leaves the work waiting.

### Business logic

```mermaid
flowchart TD
  decision{"Does the activation match?"} -->|Yes| yesPath["Continue the start checks"]
  decision -->|No| noPath["Keep the input waiting"]
```

- The requester must have written the message, and the selected people must have been able
  to see it.
- Unfinished requests stay queued when a recovery check is unavailable.

<details>
<summary>Technical details</summary>

A person can ask an assistant to pick up a message in a separate conversation.

See [Conversation turns](../README.md) for the surrounding code.

</details>

## How to run or test it

Run [the child summon test](../../../../../../apps/server/test/conversations/children/requests/child-summon.test.ts)
from the repository root with the [test services](../../../README.robot.md#tests).

```sh
nice -n 10 npx vitest run apps/server/test/conversations/children/requests/child-summon.test.ts
nice -n 10 npx vitest run apps/server/test/conversations/children/delivery/child-publication.test.ts
```
