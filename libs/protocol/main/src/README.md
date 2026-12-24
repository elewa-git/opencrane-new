# Browser message implementation

The server and browser use the same definitions to agree on what each request, reply or live update
can contain.

## What it is responsible for

Use schemas to check the shape and values of messages. Keep a saved outcome distinct from what the
reader may do now.

## Main files

- [Child requests](child-requests.ts) check the audience, payer, allowance and
  signed review before someone asks an assistant to work on a group message.
- [Message fields](message-json.ts) check JSON without removing event keys or
  changing the extra details sent by newer servers.
- [Ownership](ownership.ts) checks the saved event on each appointment or
  step-down and supplies the [types](ownership.types.ts) for both changes.
- [Provider checks](providers/README.md) cover model choices, access, switch-on and saved changes.
- [Memory](memory/README.md) checks scopes, fact lists, details and source references.
- [Live view](live-view.ts) checks the admission reply and the permission notices on the socket.
- [`index.ts`](index.ts) publishes the message definitions for callers, including
  the [welcome checks](../../agents/onboarding/src/README.md).
- [`append-receipt.ts`](append-receipt.ts) checks saved positions for chat and tool changes.
  It also checks the file id and optional scan warning for uploads and screenshots.
- [`chat-context.ts`](chat-context.ts) defines the context sent to a chat.
- [`shared-assistants.ts`](shared-assistants.ts) checks the group assistant list, model choices and changes.
  The [member's view](session-assistant.types.ts) leaves out administrative grants.
- [`overview.ts`](overview.ts) checks organisation tasks and the page cursor.
  [Values](overview-values.types.ts) name the allowed replies. [Types](overview.types.ts)
  describe each part of a checked page.
- [`identity.ts`](identity.ts) checks session details and first-owner replies.
- [`tool-installation.ts`](tool-installation.ts) checks registry, registration and discovery replies.
- [`integrations.ts`](integrations.ts) checks the tool list, rules and saved policy.
- [Tool definitions](tool-definition.ts) check saved input fields before a review.
  [Review types](tool-definition.types.ts) come from that same check.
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
- [`chat.ts`](chat.ts) checks plan offers and reports of refused or unconfirmed private replies.
- [`budgets.ts`](budgets.ts) checks limits, saved charges and spending choices.
- [`spending.types.ts`](spending.types.ts) names the budgets an admin can edit, the
  possible results of a spending stop and the call states, reasons and evidence that [`effects.ts`](effects.ts) checks.
- [`member-budget.ts`](member-budget.ts) describes a member’s own budget summary.
- [`chatgpt.ts`](chatgpt.ts) checks private account messages and hides expired readings.
- [`approvals.ts`](approvals.ts) defines what the browser can see about an approval.

## How it connects

The [server](../../../../apps/server/README.md) checks access before sharing data. The
[browser](../../../../apps/web/README.md) checks the response shape before displaying it.

See the [protocol guide](../README.md) for the wider context.

## How to run or test it

Run this from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/main
```
