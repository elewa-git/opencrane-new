# Worker subscriptions

Read [README.md](README.md) for the role of the comparison at startup and during upgrades.

## Active workers

Call [checkHandlers](src/registration.ts) from
`@opencrane/handlers-subscriptions/registration` before opening the queue or
saving a manifest. Each active job may appear once. Its event names must match
the [catalogue](../../events/main/src/handlers.ts) in order. Save only the
name and event types in job name order. Keep job functions in the worker.

Use `RegisteredSubscription` for the catalogue name and ordered event types of
a live worker. A saved [subscription](src/subscriptions.types.ts) may also refer
to a retired job. The operator needs both lists to plan an upgrade.

## Input

Import `subscriptionChanges(stored, current)` from
`@opencrane/handlers-subscriptions/changes`. Each argument contains a JSON array.
The Zod schema [subscriptionSchema](src/changes.ts) checks each row.
A row has a string `name` and an array of strings in `eventTypes`. Other fields
do not affect the comparison. Malformed JSON raises a syntax error. A different
shape raises `Invalid dispatcher manifest`. Old job names need not be in the
current catalogue. The latest entry for a repeated job supplies its event names.

## Result

Use `SubscriptionChange` from `@opencrane/handlers-subscriptions/types`.
Return changed jobs in order of first appearance in the saved list, then new
jobs in order of first appearance in the proposed list. Keep the event order
from each source. A change in order alone does not add or remove a subscription.

The initial `eventCount` is zero. The [upgrade scan](../dispatcher/src/upgrade-scan.ts)
counts matches through the dispatcher checkpoint. The comparison acquires no lock
and writes no state.
