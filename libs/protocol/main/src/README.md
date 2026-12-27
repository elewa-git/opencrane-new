# Browser message implementation

The server and browser use the same definitions to agree on what each request, reply or live update
can contain.

## What it is responsible for

Use schemas to check the shape and values of messages. Keep a saved outcome distinct from what the
reader may do now.

## Main files

Only the chat contracts in [`chat.ts`](chat.ts) remain in this folder. The other entries link to
sibling packages.

- [Socket messages](../../connection/socket/src/messages.ts) include [greetings and event checks](../../connection/checks/README.md)
  as well as subscriptions and live updates.
- [Conversation checks](../../conversations/main/README.md) check the participants and
  mode in each conversation returned by [chat](chat.ts).
- [Child requests](../../conversations/children/README.md) check the audience, payer, allowance and
  signed review before someone asks an assistant to work on a group message.
- [Message fields](../../json/src/message-json.ts) check JSON without removing event keys or
  changing the extra details sent by newer servers.
- [Provider replies](../../models/providers/README.md) cover usage and refused choices.
- [Chat defaults](../../models/chat-default/README.md) cover setup and the switch to managed calls.
- [Chat subscriptions](chat.ts) check which conversation the browser wants to follow.
  Import [assistant messages](../../agents/README.md) directly from their own packages.
- [Saved receipts](../../record/receipts/src/append-receipt.ts) check chat and tool changes. Import
  `@opencrane/protocol-record-receipts` directly for the position and file checks.
  It also checks the file id and optional scan warning for uploads and screenshots.
- [Session defaults](../../conversations/main/src/session-defaults.ts) give the browser the initial Memory choice for an assistant.
- [Personal context](../../connection/socket/src/chat-context.ts) checks updates about the
  member’s own assistant and budget.
- [Shared assistants](../../agents/shared/README.md) checks the group assistant list,
  model choices and changes. A member's view leaves out administrative grants.
- [Status](../../status/src/README.md) checks the status shown with each integration.
- [Register](../../tools/register/src/README.md) checks the organisation list and each tool server name.
- [Tool policy](../../tools/policy/src/integrations.ts) checks the tool list, rules and saved policy.
- [Server facts](../../tools/facts/src/integration-facts.ts) check the saved facts about a tool server.
- [Hosted admission](../../tools/hosted/src/admission.ts) contains the admission contract for hosted tools.
- [Tool publication](../../tools/publication/src/README.md) checks gateway publication evidence.
- [`personal-connections.ts`](../../tools/personal/src/personal-connections.ts) checks sign-ins, key changes and assistant choices.
- [Profile types](../../tools/personal/src/personal-connections.types.ts) distinguish a list row from the details shown before revocation.
- [Add-on requests](../../tools/addons/README.md) share [checked types](../../tools/addons/src/addon-requests.types.ts)
  for the member's request, the admin's decision and the public reply.
- [Personal tool choices](../../tools/permissions/README.md) use the same check in Server and Tools.
- [Tool access](../../tools/access/src/README.md) checks tool audiences, changes and explanation links.
- [`chat.ts`](chat.ts) checks plan offers and reports of refused or unconfirmed private replies.
- [Budget data](../../models/budgets/src/README.md) checks limits, saved charges and spending choices.
- [Budget scope](../../../events/fields/src/budget.types.ts) identifies the payer.
  [Spending choices](../../models/spending/src/spending.types.ts) cover stops and call reviews.
- [The private budget](../../models/budgets/src/member-budget.ts) describes a member’s own budget summary.
- [`chatgpt.ts`](../../models/chatgpt/src/chatgpt.ts) checks private account messages and hides expired readings.
- [`approvals.ts`](../../tools/approvals/src/approvals.ts) defines what the browser can see about an approval.

## How it connects

Web takes the [group directory checks](../../people/groups/src/README.md)
from the People package. A shared assistant can name a group as its payer.

The [server](../../../../apps/server/README.md) checks access before sharing data. The
[browser](../../../../apps/web/README.md) checks the response shape before displaying it.

See the [protocol guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/main
```
