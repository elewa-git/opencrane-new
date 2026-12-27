# Budgets

[OpenCrane](../../README.md) › [Libraries](../README.md) › Budgets

**Controlling spending on paid calls**

Identify who pays → **Count charges already reported** → Check the money still available

## What this is

Paid model calls can overrun a limit if earlier charges are overlooked. This step works out
how much money one OpenCrane installation, called a silo, still has available. The
organisation can have its own limit, with separate limits for paying groups and assistants.

## Where it fits

The budget writer uses the balance before another paid call starts, and Server uses the same
calculation for the spending pages and stop messages.

[Budget](../../apps/budget/README.md) takes the writer lease for one silo.
The [budget actor](actor/README.md) and the
[spending projection](accounting/README.md)
use the same replay functions. [Budget events](../events/budgets/README.md)
define the data that can be saved.

```mermaid
flowchart LR
  writer["Budget writer"] -.-> limits["Spending limits"]
  server["Server"] -.-> limits
  server -.-> choices["Spending choices"]
  choices -.-> pages["Budget pages"]
  server -.-> pages
  server -.-> stops["Turn spending stops"]
  stops -.-> replay
  pages -.-> replay
  limits -.-> replay["Budget replay"]
  writer -.-> replay
  writer -.-> settlement["Budget settlement"]
  settlement -.-> replay
  accounts["Spending projection"] -.-> replay
  replay -.-> reservations["Reservations"]
  writer -.-> reservations
  replay -.-> events["Budget events"]
  replay -.-> pricing["Model pricing"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Is enough money available?"} -->|Yes| yesPath["Continue the reservation checks"]
  decision -->|No| noPath["Hold back the call"]
```

- Charges already reported for the same period count before another paid call can start.
- A reservation ties each call to its payer and the price in force at the time.
- If the writer restarts before usage arrives, replaying the saved records restores the
  reservation and keeps the right payer.
- Delegated work must still fit the original allowance, and a spending stop identifies the
  affected calls and unfinished turns.
- When the event log does not reply, a recovery check finds out whether the change was
  saved.

## What it is responsible for

[Command checks](commands/README.md) identify the two services carrying a private
request and check the saved change against the signed request.
[Spending limits](ceilings/README.md) checks retries, restores a missing
default payer and verifies who can see a saved receipt.
[Limit changes](limits/README.md) checks the administrator's signed request
and the writer lease before a spending limit changes.
The [choice reader](choices/README.md) checks which groups and shared
assistants an administrator can select.
The [page reader](pages/README.md) reads the saved snapshot and can apply newer
events before returning the balance. It also selects one member's charges
by model for the private chat view.
[Accounting](accounting/README.md) builds the tables that show both the
original reservation and the charges reported later.
[Turn spending stops](stops/README.md) checks that delegated work can still
use the original allowance. It explains which calls a stop affected and
which unfinished turns still need the message.
[Stopped turns](stopped-turns/README.md) finds the turns funded by a stopped
budget and records their stop requests. This needs its own check because
saving a budget stop does not end a running turn.
[Write recovery](writer/README.md) checks whether a spending change was
saved when the event log did not reply.
[Reservations](reservations/README.md) matches a hold to the original payer and call.
[Settlement](settlement/README.md) sends local usage reports to the active
writer and compares those reports with the original call and its price.
[Replay](replay/README.md) checks holds, charges and stops in the order
they were saved. All limits and final charges are whole euro cents.
The [budget actor](actor/README.md) decides paid calls and budget changes in
order against confirmed spending for the budget app.
[Root budgets](root/README.md) checks a single run's allowance and wider
limits before paid work starts in model admission, child computer starts,
memory maintenance and routine checks.
[Stop evidence](stop-evidence/README.md) checks that a saved pause, removal
or approval decision applies to the affected run before Server or the budget
actor handles a stop.
[Reconciliation](reconciliation/README.md) checks saved evidence, current
access and newer spending changes when an administrator lists, opens or
resolves a charge in Server.

## Processes it handles

A reservation ties a call to its payer and the price in force at the time.
The writer records the charge when usage arrives. If the writer restarts
first, replay restores the reservation so a later receipt still has the
right payer.

## How to run or test it

Run `nice -n 10 npx vitest run libs/budgets/replay/test` from the repository
root. The replay tests need no credentials or network access.

## Where to read more

See [the service guide](../../apps/budget/README.md) for startup and recovery
and [the replay rules](replay/README.robot.md) for handling older receipts.
The [technical guide](README.robot.md) has complete examples for spending limits
and stopped turns.
