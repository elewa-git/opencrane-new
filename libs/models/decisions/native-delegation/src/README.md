# Delegated turns and calls

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Model decision support](../../README.md) › [Delegated turn checks](../README.md) › Delegated turns and calls

Start with the native call check, which brings together the signed turn, the current computer
and the saved delegation.

## Main files

- [native-call-check.ts](native-call-check.ts) — Check delegated calls and recover internal
  reservations
- [descendant-admission.ts](descendant-admission.ts) — Save delegated turns and recheck their
  access and payer
- [descendant-rules.ts](descendant-rules.ts) — Decide whether delegated work fits inside its
  original turn
- [descendant-history.ts](descendant-history.ts) — Summarise the turns and delegated work on one
  computer
- [native-call.types.ts](native-call.types.ts) — Describe the computer, turn and delegation
  details shared by the checks

[Verification](../README.robot.md#verification)
