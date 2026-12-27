# Personal OAuth renewal

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › Personal OAuth renewal

**Refreshing an expiring sign-in token for a personal connected account**

Account token nears expiry → **Claim, exchange and save renewal** → New generation recorded in history

Sign-in tokens expire and must be renewed smoothly so a member keeps working without triggering
duplicate provider requests. Tying each exchange to one live worker claim prevents replays or
restarts from overwriting credentials or interrupting active access.

## Where it fits

The personal OAuth refresh runtime calls this package to start or join an attempt, claim a
worker and record the verified generation. It passes the returned attempt reference and
original claim through the renewal flow, and revocation modules also call its helpers to
prepare account history and inspect private material.

### Business logic

```mermaid
flowchart TD
  decision{"Does this invocation hold the original live claim?"} -->|Yes| accepted["Exchange credentials once and verify the provider reply"]
  decision -->|No| other["Block provider contact and allow recovery of saved bytes only"]
```

- Saving an internal renewal reference grants no provider send and no tool permission.
- Only the original live claim object authorises a single provider exchange, so copied receipts
  and restarts recover private bytes without sending again.
- Existing live access tokens are preserved before earlier renewal credentials are discarded.

[Renewal workflow modules](src/README.md) · [Renewal safety tests](test/README.md) · [Technical guide](README.robot.md)
