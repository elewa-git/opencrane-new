# Request stages, failures and root allowance

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Side conversations](../../README.md) › [Side conversation requests and activation](../README.md) › Request stages, failures and root allowance

Start with the core request workflow to follow previews, creation, first input and retries
before reading activation, failure tracking and root allocation.

## Main files

- [child-activation.ts](child-activation.ts) — Verify prior stages within the write deadline
  and save one activation event per request
- [child-failure.ts](child-failure.ts) — Track blocking start failures and retries while
  refusing to fail an already active side conversation
- [child-requests.ts](child-requests.ts) — Preview, validate, create, seed first input and
  retry side conversation requests with stable stage identities
- [child-requests.types.ts](child-requests.types.ts) — Define option, input, budget and
  stream-bound write contracts for side conversation stages
- [child-root.ts](child-root.ts) — Load preparation details, verify provider and computer
  eligibility and allocate the server-prepared child root allowance

[Verification](../README.robot.md#verification)
