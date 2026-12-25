# Personal ChatGPT plan

A member can link a plan from Account or Spending. The same usage limits
appear in their private chat when ChatGPT has supplied a current reading.

## What it is responsible for

Check the saved connection when the page opens. Ask for confirmation before
disconnecting. Ignore old replies when the member leaves the page.

## Main files

The [store](chatgpt-connection.store.ts) handles [actions](chatgpt-connection.types.ts)
and verifies replies. The [expiry check](current-plan-usage.ts) hides stale
windows and expired manual resets without asking the provider again.

## How it connects

The [personal controls](../../../src/app/features/account/elements/README.md)
send requests through this store to Server. The [chat display](../../conversations/usage/ai-usage.ts)
shares the expiry check. Organisation spending cannot establish a plan limit.

## How to run or test it

Run the [account tests](../README.md#how-to-run-or-test-it). Check a cancelled
sign-in, a reply that arrives after navigation and a reading that expires while
the page is open.
