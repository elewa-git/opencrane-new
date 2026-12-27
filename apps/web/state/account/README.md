# Personal account details and usage

Each visit starts with a fresh account check. Only a member whose current
account has loaded can see the page’s budget and personal plan controls.

## What it is responsible for

- Check membership again when the tab returns and clear details on sign-out.
- Stop live budget updates on a refusal or a change of member.
- Let the member link or disconnect their own ChatGPT account.
- Retire usage windows and reset details when they expire.

## Main files

The [account store](account.store.ts) opens one visit. Its [read states](account.types.ts)
distinguish an expired session, refused access and an unavailable check.
The screen reads the next welcome step, assistant status and membership source
from the same [reply contract](../../../../libs/protocol/people/members/src/members.ts).

A [budget store](account-budget.store.ts) and a [plan store](plan/README.md)
each handle one card. A plan [action](plan/chatgpt-connection.types.ts) can start
consent, disconnect a link or request current status.

[Current plan usage](plan/current-plan-usage.ts) follows the latest reading.
It checks again at the next deadline or when the person returns to the tab.

## How it connects

The [budget store](account-budget.store.ts) asks for spending updates on
the [personal subscription](../../../../libs/protocol/connection/socket/README.md).
Server uses the signed-in session to choose whose budget to send.

[Account](../../src/app/features/account/README.md) closes private requests
when its [browser session](../identity/README.md) ends. The [live connection](../connection/README.md)
supplies budget updates. A refusal ends the subscription before another
account check decides whether to offer a retry.

[Account controls](../../src/app/features/account/elements/README.md) and
[Chat](../../src/app/features/conversations/workspace/README.md) supply readings checked by
[Protocol](../../../../libs/protocol/main/README.md). The timer never asks
the provider for another reading.

## How to run or test it

Run all [account tests](../../src/app/features/account/profile/account-screen.component.spec.ts)
to check sign-out, private details, cancellation and [budget refusal](../../src/app/features/account/elements/budget/account-budget.component.spec.ts).
The [plan tests](../../src/app/features/account/elements/connection/chatgpt-connection.component.spec.ts)
check how the display changes as the reported windows expire.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/account/**/*.spec.ts'
```
