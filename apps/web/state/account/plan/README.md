# Personal ChatGPT plan

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Personal account details and usage](../README.md) › Personal ChatGPT plan

**Using your own ChatGPT plan**

Open Account or Spending → **Link or check the plan** → See usage limits in private chat

A member who already has a ChatGPT plan can link it to OpenCrane. This part checks the saved
link, handles disconnecting and shows the plan's limits when ChatGPT has supplied a current
reading.

## What it is responsible for

Check the saved connection when the page opens. Ask for confirmation before
disconnecting. Ignore old replies when the member leaves the page.

## Main files

The [store](chatgpt-connection.store.ts) handles [actions](chatgpt-connection.types.ts)
and verifies replies. The [expiry check](current-plan-usage.ts) hides stale
windows and expired manual resets without asking the provider again.

## How it connects

The personal controls send requests through this store to the server, and private chat uses
the same expiry check.

The [personal controls](../../../src/app/features/account/elements/README.md)
send requests through this store to Server. The [chat display](../../conversations/usage/ai-usage.ts)
shares the expiry check. Organisation spending cannot establish a plan limit.

### Business logic

```mermaid
flowchart TD
  decision{"Is the reading still current?"} -->|Yes| yesPath["Usage limits are shown"]
  decision -->|No| noPath["Expired limits are hidden"]
```

- Disconnecting a plan needs the member's confirmation.
- Expired limits are hidden without asking the provider again.
- Replies that arrive after the member leaves are ignored.
- Organisation spending cannot be used to work out a personal plan limit.

## How to run or test it

Run the [account tests](../README.md#how-to-run-or-test-it). Check a cancelled
sign-in, a reply that arrives after navigation and a reading that expires while
the page is open.
