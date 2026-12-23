# Account readings

A member sees the same remaining ChatGPT plan allowance in Account and
in private chat. Each reading expires even if the page stays open.

## What it is responsible for

Check the age of the provider’s reading and hide windows or reset details
when they expire. Release the timer and tab listener when the view closes.

## Main files

[Current plan usage](current-plan-usage.ts) follows the latest reading.
It checks again at the next deadline or when the person returns to the tab.

## How it connects

[Account controls](../../src/app/features/account/elements/README.md) and
[Chat](../../src/app/chat/README.md) supply readings checked by
[Protocol](../../../../libs/protocol/main/README.md). The timer never asks
the provider for another reading.

## How to run or test it

The [plan tests](../../src/app/features/account/elements/chatgpt-connection.component.spec.ts)
check how the display changes as the reported windows expire.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/chatgpt-connection.component.spec.ts'
```
