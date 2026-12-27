# Spending checks

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Model use in the browser](../README.md) › Spending checks

**Controlling AI spending**

Notice a stopped reply → **Check costs and limits** → Review a missing amount

A chat reply can stop, leaving the person wondering why. This part of the website lets them
check the reason. It also helps owners and admins see costs, adjust limits and review calls
whose final amount is missing.

## What it is responsible for

- Check the reported spending and the calls that still need attention.
- Distinguish a lost reply from an explicit refusal or loss of access.
- Match a saved decision to the call, command and evidence under review.

## Main files

The [stop notice store](stops/budget-stop.store.ts) checks one conversation and turn on
opening, reconnection or the end of a turn. It also checks on request. It keeps
the last saved details if Server is unavailable. A different turn or a loss of
access clears those details before any late reply can restore them. The
[inputs](stops/budget-stop.types.ts) tell it which turn the person can still see.

The [limit editor](limits/budget-limit.store.ts) keeps a draft for this visit. A usage report
can advance the budget version while the person is typing. The store replaces an
amount only if that saved limit changed. It cancels the previous group or assistant
lookup before starting another and clears choices if access ends.

The [review draft](effects/effect-resolution.store.ts) holds the amount, evidence
reference and fingerprint for one drawer. It can ask the drawer to focus
the first problem. Closing the drawer leaves a submitted decision with the page.

The [read and review states](spending.types.ts) distinguish a missing
call, a temporary failure and a change of access. They reuse the final
call outcomes in [Protocol](../../../../../libs/protocol/models/spending/src/spending.types.ts).
A saved decision can still be waiting for the budget to apply it.
The editor takes its payer choices from the
[budget request](../../../../../libs/protocol/models/budgets/src/budgets.ts).
The store checks each choice before changing whose limit the editor shows.
[Choice replies](../../../../../libs/protocol/models/budgets/src/choices.ts)
keep a saved zero distinct from an unavailable amount.

The [page store](spending.store.ts) follows pending decisions by call ID.
The page sees the call ID and reminder text. Its copy contains no submitted
evidence or request controller. The store keeps the original command until
the latest evidence confirms its outcome.
The [budget store](limits/budget.store.ts) keeps the saved limits and change reference.
Both use the same access check. A refusal on one request clears both sections
and prevents a late reply from restoring the previous data.
[Page status](spending-view.ts) combines the latest reads for an announcement.

[Spending reads](requests/spending-reads.ts) check each response before the page
uses its amounts. [Call review](effects/effect-rules.ts) distinguishes ordinary waits for usage
from calls needing attention. The count and the review list both use those
checks. The same file compares a saved decision
with the original request. It checks the expected sequence and permits
only whole cents when entering a charge.

## How it connects

The chat uses the stop notice, while the spending page reads the budget and the list of
calls separately.

The [page](../../../src/app/features/models/spending/README.md) asks for the
budget separately from the list of calls. Only opening one call fetches its
detailed evidence. [Budget checks](../../../../../libs/protocol/models/budgets/README.md)
and [call reviews](../../../../../libs/protocol/models/effects/README.md)
check each reply from [Server](../../../../server/README.md).
The [euro formatter](../spending-money.ts) also formats the
amount in a review message.

### Business logic

```mermaid
flowchart TD
  decision{"Is the final amount known?"} -->|Yes| yesPath["Show the final cost"]
  decision -->|No| noPath["Check whether it needs review"]
```

- A failed read is never shown as a zero charge, although a confirmed zero is valid.
- A lost reply keeps the original decision until the latest evidence confirms its outcome.
- A draft limit is replaced only if that saved limit has changed.
- Losing access clears protected details and blocks late replies.

## How to run or test it

The [review tests](effects/effect-resolution.store.spec.ts) check that a reported cost
prevents release, that a zero charge is valid and that a pending save cannot repeat.
The [page tests](spending.store.spec.ts) hold a request open while access changes.
They also check that the store can follow an uncertain change without posting twice.
The [draft tests](limits/budget-limit.store.spec.ts) cover updates while typing, cancellation,
loss of access and limits of zero.
The [save checks](requests/spending-reads.spec.ts) exercise refusals and amounts,
and the [call tests](effects/effect-rules.spec.ts) compare a reply with the submitted evidence.
Run both from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/models/spending/**/*.spec.ts'
```
