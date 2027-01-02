# Personal account flow

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [Personal tool accounts](../README.md) › Personal account flow

Start with connection setup, because it chooses the sign-in method from the saved catalogue and
installed services.

## Main files

- [oauth-refresh-runtime.ts](oauth-refresh-runtime.ts) — Renew the selected account during
  trusted turn preparation
- [personal-connection-hint.ts](personal-connection-hint.ts) — Suggest sign-in or consent for
  an eligible tool server
- [personal-connection-needs.ts](personal-connection-needs.ts) — List missing accounts and
  explain why each is needed
- [personal-connection-setup.ts](personal-connection-setup.ts) — Choose a supported connection
  method and assemble its services

[Verification](../README.robot.md#verification)
