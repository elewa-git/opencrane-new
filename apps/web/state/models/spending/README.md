# Spending checks

An owner or admin can check the cost of model calls and review a call whose
final amount is still missing. A failed read cannot stand in for a zero charge.

## What it is responsible for

- Check the reported spending and the calls that still need attention.
- Distinguish a lost reply from an explicit refusal or loss of access.
- Match a saved decision to the call, command and evidence under review.

## Main files

The [limit editor](budget-limit.store.ts) keeps a draft for this visit. A usage report
can advance the budget version while the person is typing. The store replaces an
amount only if that saved limit changed. It cancels the previous group or assistant
lookup before starting another and clears choices if access ends.

[Spending reads](spending-reads.ts) check each response before the page
uses its amounts. [Call review](effect-rules.ts) compares a saved decision
with the original request. It checks the expected sequence and permits
only whole cents when entering a charge.

## How it connects

The [page](../../../src/app/features/models/spending/README.md) asks for the
budget separately from the list of calls. Only opening one call fetches its
detailed evidence. [Protocol](../../../../../libs/protocol/main/README.robot.md#account-links-and-spending)
checks the reply from [Server](../../../../server/README.md).
The [euro formatter](../../../src/app/elements/spending-money.ts) also formats the
amount in a review message.

## How to run or test it

The [draft tests](budget-limit.store.spec.ts) cover updates while typing, cancellation,
loss of access and limits of zero.
The [save checks](spending-reads.spec.ts) exercise refusals and amounts,
and the [call tests](effect-rules.spec.ts) compare a reply with the submitted evidence.
Run both from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/models/spending/*.spec.ts'
```
