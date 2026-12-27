# Sign-in source

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Personal ChatGPT plans](../../README.md) › [ChatGPT sign-in and renewal](../README.md) › Sign-in source

Start with the provider checks to understand how a sign-in is trusted, then follow renewal for
existing connections.

## Main files

- [provider.ts](provider.ts) — Verify provider sign-in, exchange codes and request renewed
  grants
- [provider.types.ts](provider.types.ts) — Define client, sign-in attempt and grant status
  types
- [registration.ts](registration.ts) — Validate the hosted application registration
- [renewal.ts](renewal.ts) — Decide when to renew a grant and save the outcome

[Verification](../README.robot.md#verification)
