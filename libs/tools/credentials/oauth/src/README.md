# Check saved OAuth accounts

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool credentials](../../README.md) › [OAuth checks for tool accounts](../README.md) › Check saved OAuth accounts

**Checking a saved sign-in**

Validate the sign-in settings → **Match a renewal to its account** → Use the confirmed account state

A renewed sign-in should continue the account a member already approved. The operator's
settings are checked before sign-in. When saved events are replayed, any recorded
replacement is compared with the saved account and renewal attempt.

## What it is responsible for

Check the settings before sign-in. During replay, establish whether the saved
account can accept the recorded replacement.

## Main files

- [oauth-configuration.ts](oauth-configuration.ts) validates the operator settings and calculates their digest.
- [oauth-policy.ts](oauth-policy.ts) checks a policy revision against the saved publication.
- [oauth-refresh-fold.ts](oauth-refresh-fold.ts) derives the confirmation ID used at sign-in and
  renewal. It also checks when to renew and whether a recorded renewal matches.
- [Renewal evidence](oauth-refresh.types.ts) describes the saved account, attempt and claim.

## How it connects

The account worker contacts the provider and handles tokens, while these separate checks
tell callers whether the saved records agree.

[Connection events](../../../../events/connections/main/README.md) describe attempts
and claims. The [review check](../../../../projections/tools/policy/src/tool-policy.ts)
decides whether a recovered catalogue is current. The
[account worker](../../../accounts/src/oauth/README.md) performs the external operation.

### Business logic

- Settings must pass their checks before sign-in begins.
- A replacement is accepted only when it matches the saved account, attempt and claim.

## How to run or test it

Run the [selection tests](../README.md#how-to-run-or-test-it) with the local
event store and access services.
