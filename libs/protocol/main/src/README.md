# Browser message implementation

The server and browser use the same definitions to agree on what each request, reply or live update
can contain.

## What it is responsible for

Use schemas to check the shape and values of messages. Keep a saved outcome distinct from what the
reader may do now.

## Main files

- [Conversation checks](../../conversations/main/README.md) check the participants and
  mode in each conversation returned by [chat](chat.ts).
- [Child requests](child-requests.ts) check the audience, payer, allowance and
  signed review before someone asks an assistant to work on a group message.
- [Message fields](../../json/src/message-json.ts) check JSON without removing event keys or
  changing the extra details sent by newer servers.
- [Provider replies](../../models/providers/README.md) cover usage and refused choices.
- [Chat defaults](../../models/chat-default/README.md) cover setup and the switch to managed calls.
- [Memory changes](memory/README.md) check commands for saving and changing facts.
- [`index.ts`](index.ts) publishes the message definitions for callers, including
  the [welcome checks](../../agents/onboarding/src/README.md).
- [Saved receipts](../../record/receipts/src/append-receipt.ts) check chat and tool changes. Import
  `@opencrane/protocol-record-receipts` directly for the position and file checks.
  It also checks the file id and optional scan warning for uploads and screenshots.
- [Session defaults](session-defaults.ts) give the browser the initial Memory choice for an assistant.
- [`chat-context.ts`](chat-context.ts) defines the context sent to a chat.
- [`shared-assistants.ts`](shared-assistants.ts) checks the group assistant list, model choices and changes.
  The [member's view](session-assistant.types.ts) leaves out administrative grants.
- [`overview.ts`](overview.ts) checks organisation tasks and the page cursor.
  [Values](overview-values.types.ts) name the allowed replies. [Types](overview.types.ts)
  describe each part of a checked page.
- [`integrations.ts`](integrations.ts) checks the tool list, rules and saved policy.
- [`tool-publication.ts`](tool-publication.ts) checks gateway publication evidence.
- [`personal-connections.ts`](personal-connections.ts) checks sign-ins, key changes and assistant choices.
- [Profile types](personal-connections.types.ts) distinguish a list row from the details shown before revocation.
- [Add-on requests](addon-requests.ts) share [checked types](addon-requests.types.ts)
  for the member's request, the admin's decision and the public reply.
- [Personal tool choices](tool-permissions.types.ts) use the
  [same check](tool-permissions.ts) in Server and Tools.
- [`tool-access.ts`](tool-access.ts) checks tool audiences, changes and explanation links.
- [`members.ts`](members.ts) describes Account, the directory, invitations and their acceptance,
  role changes, the [reviewed removal command](member-removal.types.ts) and its receipt.
  [People](../../people/inventory/README.md) checks the access reviewed before removal.
- [`chat.ts`](chat.ts) checks plan offers and reports of refused or unconfirmed private replies.
- [Budget data](../../models/budgets/src/README.md) checks limits, saved charges and spending choices.
- [Budget scope](../../../events/fields/src/budget.types.ts) identifies the payer.
  [Spending choices](../../models/spending/src/spending.types.ts) cover stops and call reviews.
- [The private budget](../../models/budgets/src/member-budget.ts) describes a member’s own budget summary.
- [`chatgpt.ts`](chatgpt.ts) checks private account messages and hides expired readings.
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
