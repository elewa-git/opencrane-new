# Check saved OAuth accounts

Keep the settings and history checks independent of the caller that handles tokens.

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

[Connection events](../../../../events/connections/main/README.md) describe attempts
and claims. The [review check](../../../../projections/main/src/tool-policy.ts)
decides whether a recovered catalogue is current. The
[account worker](../../../accounts/src/oauth/README.md) performs the external operation.

## How to run or test it

Run the [selection tests](../README.md#how-to-run-or-test-it) with the local
event store and access services.
