# Verification source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model Provider Operations](../../README.md) › [Provider connection checks](../README.md) › Verification source

Start with the main verification flow, because it links the administrator's request to the
single attempt and its recorded outcome.

## Main files

- [provider-permission.ts](provider-permission.ts) — Check the signed permission, gateway
  request and budget permit
- [provider-routes.ts](provider-routes.ts) — Authenticate gateway calls and release a key for
  the approved request
- [provider-routes.types.ts](provider-routes.types.ts) — Describe the services and credentials
  the routes need
- [provider-verification.ts](provider-verification.ts) — Authorise, record and run a provider
  check
- [provider-verification.types.ts](provider-verification.types.ts) — Define valid commands,
  dispatch evidence and accepted outcomes

[Verification](../README.robot.md#verification)
