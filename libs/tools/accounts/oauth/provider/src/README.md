# Provider transport and redirect checks

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Provider Transport and Redirects](../README.md) › Provider transport and redirect checks

Open the provider exchange transport first to inspect deadline, address pinning and payload
limits, then review the redirect URI validation.

## Main files

- [oauth-exchange.ts](oauth-exchange.ts) — Send one bounded, address-pinned OAuth token or
  revocation request to an approved provider and validate safe reply fields
- [oauth-redirect.ts](oauth-redirect.ts) — Validate OAuth redirect addresses while allowing
  exact loopback HTTP solely for local browser callbacks

[Verification](../README.robot.md#verification)
