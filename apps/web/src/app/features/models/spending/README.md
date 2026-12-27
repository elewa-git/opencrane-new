# Spending

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Models in the website](../README.md) › Spending

**Managing the cost of AI work**

Members use paid models → **Review charges and budgets** → Raise a limit or settle a call

Paid model calls count towards a budget. Owners and admins come here to see reported
charges, change limits and settle calls whose final cost is unknown. Someone in a chat can
also learn why a spending limit stopped a reply.

## What it is responsible for

- Lets admins add an organisation OpenAI key and run a free connection check. A paid test needs separate consent.
- Lets each admin link only their own ChatGPT plan. Other members have the same personal control under Account.
- Shows global, paying-group and assistant budgets at `/org/spending`. A paying group is the group whose budget pays for work.
- Counts only reported charges. A call may take spending over a limit. The server blocks new paid calls until the limit resets or an admin raises it above current spending. Running calls stay in a waiting count.
- Opens the editor on **Edit limits**. Enter euros with up to two decimal places and choose groups or assistants by name. The editor sends whole cents and keeps a draft when only usage changes.
- Keeps typed values when a selected group or shared assistant is unavailable and asks for another choice.
- Shows evidence for an unresolved call so an owner or admin can confirm the charge or verify the call was never sent.
- Keeps pending decisions with their original references while another call is reviewed. Access loss clears budgets, references and the open drawer.

## Main files

| File | What it does |
| --- | --- |
| [Budget stop notice](stops/budget-stop-notice.component.ts) | Explain which limit stopped a reply. Show only the amounts the [stop store](../../../../../state/models/spending/stops/budget-stop.store.ts) receives for this reader. |
| `spending.component.*`, [spending reads](../../../../../state/models/spending/requests/spending-reads.ts), [page status](../../../../../state/models/spending/spending-view.ts) | Load budgets and calls and coordinate page status. |
| `budget-limit-editor.component.*`, `money-card.component.*`, [money formatter](../../../../../state/models/spending-money.ts) | Display amounts and edit a [budget draft](../../../../../state/models/spending/limits/budget-limit.store.ts). |
| `held-effects-list.component.*`, `effect-evidence-list.component.*` | List unresolved calls and their recorded evidence. |
| `effect-resolution-drawer.component.*`, [call review](../../../../../state/models/spending/effects/effect-rules.ts) | Review a final charge or proof a call was not sent using a [private draft](../../../../../state/models/spending/effects/effect-resolution.store.ts). |

## How it connects

The page checks the amounts it receives before showing them and sends each decision to be
saved. A separate budget check decides whether a new paid call may start.

[Organisation](../../organisation/README.md) supplies navigation.
The page displays [budget and charge choices](../../../../../../../libs/protocol/models/spending/src/spending.types.ts).
The stores check the replies before the page shows them.
The [page store](../../../../../state/models/spending/README.md)
keeps a pending review tied to its call when another drawer opens. The page
refreshes the two connection controls alongside the budget and call list.
[Models & providers](../providers/README.md) links here for budgets.
[Shared controls](../../../elements/README.md) supply the review drawer.
[The server](../../../../../../server/README.md) supplies amounts, saves decisions and checks the budget before each paid call.

Browse [all website pages and shared controls](../../../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Has the limit been reached?"} -->|Yes| yesPath["Block new paid calls"]
  decision -->|No| noPath["Continue with the other checks"]
```

- Only reported charges count, so a call may take spending over a limit. New paid calls are
  then blocked until the limit resets or an admin raises it above current spending.
- Running calls stay in a separate waiting count.
- An unresolved call needs a confirmed charge or proof that it was never sent, and its
  original reference is kept during review.
- The free connection check needs no payment, while a paid test needs separate consent. Each
  person links only their own ChatGPT plan.
- Typed values survive when a chosen group or assistant becomes unavailable. Losing access
  clears budgets, references and the open drawer.

## How to run or test it

The [save tests](../../../../../state/models/spending/requests/spending-reads.spec.ts) check that only the
[exact refusal](../../../../../../../libs/protocol/main/README.robot.md#account-links-and-spending)
keeps an unconfirmed change available for correction.

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/models/spending/**/*.spec.ts' \
  --include='../state/models/spending/**/*.spec.ts'
```
